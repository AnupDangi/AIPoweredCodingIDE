const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');
const { spawn } = require('child_process');

// Load environment variables
try {
  require('dotenv').config();
  console.log('Environment variables loaded successfully');
} catch (error) {
  console.log('dotenv not available or .env file not found:', error.message);
}

let mainWindow;
let splash;
let shell = null;
let shellRestartCount = 0;
const MAX_SHELL_RESTARTS = 5;

// PERMANENT FIX: Configure cache and permissions before app ready
const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

// Set custom cache directory to avoid permission issues
const userDataPath = path.join(__dirname, '.electron-data');

// Kill any existing cache processes first
try {
  app.setPath('userData', userDataPath);
  app.setPath('cache', path.join(userDataPath, 'cache'));
  app.setPath('logs', path.join(userDataPath, 'logs'));
} catch (error) {
  console.log('Cache path setup info:', error.message);
}

// Disable ALL problematic cache features
app.commandLine.appendSwitch('--disable-http-cache');
app.commandLine.appendSwitch('--disable-gpu-sandbox');
app.commandLine.appendSwitch('--disable-web-security');
app.commandLine.appendSwitch('--disable-features', 'VizDisplayCompositor');
app.commandLine.appendSwitch('--no-sandbox');
app.commandLine.appendSwitch('--disable-dev-shm-usage');
app.commandLine.appendSwitch('--disable-extensions');
app.commandLine.appendSwitch('--disable-background-timer-throttling');
app.commandLine.appendSwitch('--disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('--disable-renderer-backgrounding');
app.commandLine.appendSwitch('--disable-field-trial-config');
app.commandLine.appendSwitch('--disable-ipc-flooding-protection');

// Create splash window
function createSplashWindow() {
  splash = new BrowserWindow({
    width: 450,
    height: 350,
    transparent: false,
    frame: false,
    alwaysOnTop: true,
    center: true,
    show: false,
    resizable: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });
  
  splash.loadFile(path.join(__dirname, 'src', 'splash.html'));
  
  splash.once('ready-to-show', () => {
    splash.show();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false, // Initially hidden
    icon: nativeImage.createFromPath(path.join(__dirname, '..', 'logo', 'logo.png')),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      webSecurity: false // Needed for Monaco to work properly
    },
  });

  mainWindow.loadFile('./src/index.html');
  
  // Show window when ready
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });
  
  // Open DevTools in development
  if (process.env.NODE_ENV === 'development') {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(() => {
  // Ensure user data directory exists
  try {
    if (!fs.existsSync(userDataPath)) {
      fs.mkdirSync(userDataPath, { recursive: true });
    }
  } catch (error) {
    console.log('Cache directory creation info:', error.message);
  }
  
  // Show splash screen first
  createSplashWindow();
  
  // Create workspace directory if it doesn't exist
  const workspacePath = path.join(__dirname, 'workspace');
  if (!fs.existsSync(workspacePath)) {
    fs.mkdirSync(workspacePath, { recursive: true });
  }
  
  // Create default test file
  const testFilePath = path.join(workspacePath, 'test.js');
  if (!fs.existsSync(testFilePath)) {
    fs.writeFileSync(testFilePath, 'console.log("Hello from test.js!");');
  }
  
  // After splash delay, show main window
  setTimeout(() => {
    createWindow();
    
    // Close splash window
    if (splash && !splash.isDestroyed()) {
      splash.close();
    }
    
    // Initialize terminal shell after main window is ready
    setTimeout(() => {
      initializeTerminal();
    }, 100);
  }, 1200);
});

function initializeTerminal() {
  // Don't restart if we've exceeded the limit
  if (shellRestartCount >= MAX_SHELL_RESTARTS) {
    console.error('Maximum shell restart attempts reached');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('terminal:output', '\r\nTerminal initialization failed. Please restart the application.\r\n');
    }
    return;
  }

  try {
    // Clean up existing shell if it exists
    if (shell) {
      try {
        shell.kill('SIGTERM');
      } catch (e) {
        console.log('Shell cleanup error:', e.message);
      }
      shell = null;
    }

    const workspacePath = path.join(__dirname, 'workspace');
    console.log('Starting terminal in:', workspacePath);
    
    // Use cmd.exe for Windows for better compatibility
    const shellCmd = process.platform === 'win32' ? 'cmd.exe' : 'bash';
    const shellArgs = process.platform === 'win32' ? ['/k'] : []; // /k keeps cmd open
    
    shell = spawn(shellCmd, shellArgs, {
      cwd: workspacePath,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      env: { 
        ...process.env, 
        FORCE_COLOR: '1',
        TERM: 'xterm-256color'
      },
      windowsHide: false
    });

    console.log('Shell process started with PID:', shell.pid);

    // Send initial prompt and welcome message
    if (mainWindow && !mainWindow.isDestroyed()) {
      const welcomeMsg = process.platform === 'win32' 
        ? `Microsoft Windows Terminal\r\n${workspacePath}>\r\n`
        : `Terminal ready in ${workspacePath}\r\n$ `;
      mainWindow.webContents.send('terminal:output', welcomeMsg);
    }

    // Handle shell output (stdout)
    shell.stdout.on('data', (data) => {
      const output = data.toString();
      console.log('Shell stdout:', output);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('terminal:output', output);
      }
    });

    // Handle shell errors (stderr)
    shell.stderr.on('data', (data) => {
      const output = data.toString();
      console.log('Shell stderr:', output);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('terminal:output', output);
      }
    });

    // Handle shell close
    shell.on('close', (code, signal) => {
      console.log(`Shell process closed with code ${code}, signal ${signal}`);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('terminal:output', `\r\n[Shell process exited with code ${code}]\r\n`);
        
        // Only restart if it's an unexpected exit
        if (code !== 0 && shellRestartCount < MAX_SHELL_RESTARTS) {
          shellRestartCount++;
          console.log(`Shell restart attempt ${shellRestartCount}/${MAX_SHELL_RESTARTS}`);
          setTimeout(() => {
            initializeTerminal();
          }, 2000);
        }
      }
      shell = null;
    });
    
    // Handle shell errors
    shell.on('error', (error) => {
      console.error('Shell error:', error);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('terminal:output', `[Terminal Error]: ${error.message}\r\n`);
      }
    });

    // Reset restart count on successful initialization
    shellRestartCount = 0;
    
  } catch (error) {
    console.error('Failed to initialize terminal:', error);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('terminal:output', `[Failed to initialize terminal]: ${error.message}\r\n`);
    }
  }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// IPC handlers
ipcMain.handle('save-file', async (_, filename, content) => {
  try {
    const filePath = path.join(__dirname, 'workspace', filename);
    
    // Ensure directory exists
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    
    fs.writeFileSync(filePath, content, 'utf-8');
    return { success: true, message: 'File saved successfully!' };
  } catch (error) {
    return { success: false, message: error.message };
  }
});

ipcMain.handle('open-file', async (_, filename) => {
  try {
    const filePath = path.join(__dirname, 'workspace', filename);
    const content = fs.readFileSync(filePath, 'utf-8');
    return { success: true, content };
  } catch (error) {
    return { success: false, message: error.message };
  }
});

// Handle reading files (same as open-file but different name for clarity)
ipcMain.handle('read-file', async (_, filename) => {
  try {
    const filePath = path.join(__dirname, 'workspace', filename);
    const content = fs.readFileSync(filePath, 'utf-8');
    return content;
  } catch (error) {
    throw new Error(`Failed to read file: ${error.message}`);
  }
});

ipcMain.handle('run-file', async (_, filename) => {
  return new Promise((resolve) => {
    const filePath = path.join(__dirname, 'workspace', filename);
    const workspacePath = path.join(__dirname, 'workspace');
    
    console.log('Running file:', filePath);
    
    // Send initial message to terminal
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('terminal:output', `\r\n=== Running ${filename} ===\r\n`);
    }
    
    // Determine command based on file extension
    const ext = path.extname(filename).toLowerCase();
    let command;
    let fallbackCommand = null;
    
    // Use the relative filename from workspace to handle subdirectories correctly
    const relativeFilePath = filename; // filename already contains the relative path from workspace
    
    switch (ext) {
      case '.js':
        command = `node ${relativeFilePath}`;
        break;
      case '.py':
        // On Windows, prefer 'python' over 'python3'
        if (process.platform === 'win32') {
          command = `python ${relativeFilePath}`;
          fallbackCommand = `py ${relativeFilePath}`;  // Windows Python Launcher as fallback
        } else {
          command = `python3 ${relativeFilePath}`;
          fallbackCommand = `python ${relativeFilePath}`;
        }
        break;
      case '.html':
        command = `type ${relativeFilePath}`;
        break;
      default:
        command = `node ${relativeFilePath}`;
    }
    
    console.log('Executing command:', command);
    
    // Helper function to try running a command
    const tryRunCommand = (cmd, isRetry = false) => {
      const child = spawn('cmd.exe', ['/c', cmd], {
        cwd: workspacePath,
        env: { ...process.env, FORCE_COLOR: '0' },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false
      });
      
      let allOutput = '';
      let hasOutput = false;
      
      // Handle stdout - send directly to terminal
      child.stdout.on('data', (data) => {
        const text = data.toString();
        allOutput += text;
        hasOutput = true;
        console.log('Process stdout:', text);
        
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('terminal:output', text);
        }
      });
      
      // Handle stderr - send directly to terminal
      child.stderr.on('data', (data) => {
        const text = data.toString();
        allOutput += text;
        console.log('Process stderr:', text);
        
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('terminal:output', `ERROR: ${text}`);
        }
      });
      
      // Handle process completion
      child.on('close', (code) => {
        console.log(`Process completed with exit code: ${code}`);
        
        // If Python command failed and we have a fallback, try it
        if (code !== 0 && fallbackCommand && !isRetry && ext === '.py') {
          console.log(`Command '${cmd}' failed, trying fallback: ${fallbackCommand}`);
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('terminal:output', `\r\n=== Trying fallback command: ${fallbackCommand} ===\r\n`);
          }
          tryRunCommand(fallbackCommand, true);
          return;
        }
        
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (code === 0) {
            mainWindow.webContents.send('terminal:output', `\r\n=== Process completed successfully (exit code: ${code}) ===\r\n`);
          } else {
            mainWindow.webContents.send('terminal:output', `\r\n=== Process failed (exit code: ${code}) ===\r\n`);
          }
        }
        
        // Resolve with result
        if (code === 0) {
          resolve({ 
            success: true, 
            output: allOutput || (hasOutput ? 'Process completed successfully' : 'No output generated'),
            exitCode: code
          });
        } else {
          resolve({ 
            success: false, 
            output: allOutput || `Process exited with code ${code}`,
            exitCode: code
          });
        }
      });
      
      // Handle process errors
      child.on('error', (error) => {
        console.error('Process spawn error:', error);
        const errorMsg = `SPAWN ERROR: ${error.message}\r\n`;
        
        // If it's a Python file error and we haven't tried the fallback yet
        if (fallbackCommand && !isRetry && ext === '.py' && error.code === 'ENOENT') {
          console.log(`Command '${cmd}' not found, trying fallback: ${fallbackCommand}`);
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('terminal:output', `\r\n=== Command not found, trying: ${fallbackCommand} ===\r\n`);
          }
          tryRunCommand(fallbackCommand, true);
          return;
        }
        
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('terminal:output', errorMsg);
        }
        
        resolve({ success: false, output: error.message, error: true });
      });
      
      // Set timeout to prevent hanging
      const timeout = setTimeout(() => {
        if (!child.killed) {
          console.log('Process timeout, killing...');
          child.kill();
          
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('terminal:output', '\r\n=== Process timeout (30s) ===\r\n');
          }
          
          resolve({ success: false, output: 'Process timeout after 30 seconds' });
        }
      }, 30000);
      
      // Clear timeout when process ends
      child.on('close', () => clearTimeout(timeout));
      child.on('error', () => clearTimeout(timeout));
    };
    
    // Start with the primary command
    tryRunCommand(command);
  });
});

ipcMain.handle('list-files', async () => {
  try {
    const workspacePath = path.join(__dirname, 'workspace');
    
    function getAllFilesAndFolders(dir, fileList = []) {
      const files = fs.readdirSync(dir);
      
      files.forEach(file => {
        const fullPath = path.join(dir, file);
        const relativePath = path.relative(workspacePath, fullPath);
        const stats = fs.statSync(fullPath);
        
        if (stats.isDirectory()) {
          // Add folder
          fileList.push({
            name: file,
            path: relativePath.replace(/\\/g, '/'),
            isFolder: true
          });
          // Recursively get contents
          getAllFilesAndFolders(fullPath, fileList);
        } else {
          // Add file
          fileList.push({
            name: file,
            path: relativePath.replace(/\\/g, '/'),
            isFolder: false
          });
        }
      });
      
      return fileList;
    }
    
    const items = getAllFilesAndFolders(workspacePath);
    return items;
  } catch (error) {
    console.error('Error listing files:', error);
    return [];
  }
});

ipcMain.handle('delete-file', async (_, filename) => {
  try {
    const filePath = path.join(__dirname, 'workspace', filename);
    
    // Check if it exists
    if (!fs.existsSync(filePath)) {
      return { success: false, message: 'File or folder does not exist' };
    }
    
    // Check if it's a directory or file
    const stats = fs.statSync(filePath);
    if (stats.isDirectory()) {
      // Delete directory recursively
      fs.rmSync(filePath, { recursive: true, force: true });
    } else {
      // Delete file
      fs.unlinkSync(filePath);
    }
    
    return { success: true, message: 'Deleted successfully!' };
  } catch (error) {
    return { success: false, message: error.message };
  }
});

ipcMain.handle('rename-file', async (_, oldFilename, newFilename) => {
  try {
    const oldPath = path.join(__dirname, 'workspace', oldFilename);
    const newPath = path.join(__dirname, 'workspace', newFilename);
    
    // Check if old file exists
    if (!fs.existsSync(oldPath)) {
      return { success: false, message: 'Original file does not exist' };
    }
    
    // Check if new file already exists
    if (fs.existsSync(newPath)) {
      return { success: false, message: 'A file with that name already exists' };
    }
    
    // Rename the file
    fs.renameSync(oldPath, newPath);
    
    return { success: true, message: 'File renamed successfully!', newFilename };
  } catch (error) {
    return { success: false, message: error.message };
  }
});

// Handle folder creation
ipcMain.handle('create-folder', async (event, folderPath) => {
  try {
    const workspacePath = path.join(__dirname, 'workspace');
    const fullPath = path.join(workspacePath, folderPath);
    
    // Check if folder already exists
    if (fs.existsSync(fullPath)) {
      return { success: false, message: 'Folder already exists' };
    }
    
    // Create the folder (recursive in case of nested paths)
    fs.mkdirSync(fullPath, { recursive: true });
    
    return { success: true, message: 'Folder created successfully!' };
  } catch (error) {
    return { success: false, message: error.message };
  }
});

// Terminal IPC handlers
ipcMain.on('terminal:input', (event, data) => {
  console.log('Terminal input received:', data);
  if (shell && shell.stdin && !shell.stdin.destroyed) {
    try {
      shell.stdin.write(data);
    } catch (error) {
      console.error('Error writing to shell stdin:', error);
    }
  } else {
    console.log('Shell not available or stdin destroyed');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('terminal:output', '[Terminal not available]\r\n');
    }
  }
});

ipcMain.on('terminal:write', (event, data) => {
  console.log('Terminal write received:', data);
  if (shell && shell.stdin && !shell.stdin.destroyed) {
    try {
      shell.stdin.write(data);
    } catch (error) {
      console.error('Error writing to shell:', error);
    }
  } else {
    console.log('Shell not available for write');
  }
});

ipcMain.on('terminal:clear', (event) => {
  console.log('Terminal clear requested');
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('terminal:clear');
  }
});

ipcMain.on('terminal:resize', (event, cols, rows) => {
  console.log(`Terminal resize request: ${cols}x${rows}`);
  // For now, we'll just log this - full pty resize would require node-pty
});

// New terminal initialization handler
ipcMain.handle('terminal:reinitialize', async () => {
  console.log('Terminal reinitialize requested');
  try {
    initializeTerminal();
    return { success: true, message: 'Terminal reinitialized' };
  } catch (error) {
    console.error('Error reinitializing terminal:', error);
    return { success: false, message: error.message };
  }
});

// AI Assistant IPC handler
ipcMain.handle('ask-ai', async (_, payload) => {
  console.log('AI request received:', payload.prompt);
  
  try {
    // Get API key from environment
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      console.error('GROQ_API_KEY not found in environment variables');
      return {
        success: false,
        error: 'GROQ_API_KEY not found in environment variables. Please set it and restart the application.'
      };
    }
    
    // Path to the AI processing script
    const aiScriptPath = path.join(__dirname, '..', 'ai-processing', 'groq_api.py');
    
    // Check if the AI script exists
    if (!fs.existsSync(aiScriptPath)) {
      console.error('AI processing script not found at:', aiScriptPath);
      return {
        success: false,
        error: 'AI processing system not found. Please check the installation.'
      };
    }
    
    // Prepare arguments for the Python script
    const prompt = payload.prompt || '';
    const code = payload.code || '';
    const activeFilePath = payload.activeFilePath || 'untitled';
    
    console.log('Calling AI processing script with:', {
      prompt: prompt.substring(0, 100) + (prompt.length > 100 ? '...' : ''),
      codeLength: code.length,
      activeFilePath
    });
    
    return new Promise((resolve) => {
      // Use spawn to call the Python script
      const pythonProcess = spawn('python', [aiScriptPath, prompt, code, activeFilePath], {
        cwd: path.dirname(aiScriptPath),
        env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });
      
      let stdout = '';
      let stderr = '';
      
      pythonProcess.stdout.on('data', (data) => {
        stdout += data.toString();
      });
      
      pythonProcess.stderr.on('data', (data) => {
        stderr += data.toString();
      });
      
      pythonProcess.on('close', (code) => {
        console.log(`Python process exited with code: ${code}`);
        
        if (code !== 0) {
          console.error('Python process stderr:', stderr);
          resolve({
            success: false,
            error: `AI processing failed: ${stderr || 'Unknown error'}`
          });
          return;
        }
        
        try {
          // Parse the JSON response from the Python script
          const response = JSON.parse(stdout);
          console.log('AI processing successful, response length:', response.text?.length || 0);
          resolve(response);
        } catch (parseError) {
          console.error('Failed to parse AI response:', parseError);
          console.error('Raw stdout:', stdout);
          resolve({
            success: false,
            error: `Failed to parse AI response: ${parseError.message}`
          });
        }
      });
      
      pythonProcess.on('error', (error) => {
        console.error('Python process error:', error);
        resolve({
          success: false,
          error: `Failed to start AI processing: ${error.message}`
        });
      });
      
      // Set timeout to prevent hanging
      const timeout = setTimeout(() => {
        pythonProcess.kill();
        resolve({
          success: false,
          error: 'AI processing timeout after 60 seconds'
        });
      }, 60000);
      
      pythonProcess.on('close', () => {
        clearTimeout(timeout);
      });
    });
    
  } catch (error) {
    console.error('Error in ask-ai handler:', error);
    return {
      success: false,
      error: `AI processing error: ${error.message}`
    };
  }
});
