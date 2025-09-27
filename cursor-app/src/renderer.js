// Monaco Editor Setup
require.config({ paths: { vs: '../node_modules/monaco-editor/min/vs' } });

let editor;
let currentFile = null;
let contextMenu = null;
let selectedFileItem = null;
let terminal = null;
let terminalContainer = null;

/**
 * Path utility functions
 */
const pathUtils = {
    join: (...paths) => {
        return paths
            .filter(Boolean)
            .join('/')
            .replace(/\/+/g, '/')
            .replace(/\/$/, '') || '.';
    },
    
    dirname: (filePath) => {
        if (!filePath || filePath === '.') return '';
        const parts = filePath.split('/').filter(Boolean);
        return parts.slice(0, -1).join('/') || '';
    },
    
    basename: (filePath) => {
        if (!filePath) return '';
        const parts = filePath.split('/').filter(Boolean);
        return parts[parts.length - 1] || '';
    }
};

/**
 * Global terminal output handlers - persistent across refreshes
 */
let globalTerminalDiv = null;
let lastOutput = '';
let outputHandlersSetup = false;

function setupTerminalOutputHandlers(terminalDiv) {
    console.log('Setting up terminal output handlers...');
    globalTerminalDiv = terminalDiv;
    
    // Clear any existing handlers to prevent duplicates
    if (outputHandlersSetup) {
        console.log('Output handlers already setup, skipping...');
        return;
    }
    
    // Handle terminal output from main process - CRITICAL for file execution output
    window.electronAPI.onTerminalOutput((event, data) => {
        console.log('Terminal output received (onTerminalOutput):', data);
        
        // Handle output for both xterm and fallback terminal
        if (terminal && typeof terminal.write === 'function') {
            // XTerm terminal
            console.log('Writing to XTerm terminal:', data);
            terminal.write(data);
        } else if (globalTerminalDiv) {
            // Fallback terminal
            console.log('Writing to fallback terminal:', data);
            // Remove duplicate filtering for now to ensure all output is shown
            globalTerminalDiv.textContent += data;
            globalTerminalDiv.scrollTop = globalTerminalDiv.scrollHeight;
            lastOutput = data;
        } else if (window.terminal) {
            // Use global terminal object if available
            console.log('Writing to window.terminal:', data);
            window.terminal.write(data);
        } else {
            console.warn('No terminal available for output:', data);
            // Try to find terminal div by ID as fallback
            const termDiv = document.getElementById('terminal-content');
            if (termDiv) {
                console.log('Found terminal div by ID, writing output');
                termDiv.textContent += data;
                termDiv.scrollTop = termDiv.scrollHeight;
            }
        }
    });
    
    // Alternative listener for terminal data (backup)
    window.electronAPI.onTerminalData((event, data) => {
        console.log('Terminal data received (onTerminalData):', data);
        
        // Handle data for both xterm and fallback terminal
        if (terminal && typeof terminal.write === 'function') {
            // XTerm terminal
            console.log('Writing data to XTerm terminal:', data);
            terminal.write(data);
        } else if (globalTerminalDiv) {
            // Fallback terminal
            console.log('Writing data to fallback terminal:', data);
            globalTerminalDiv.textContent += data;
            globalTerminalDiv.scrollTop = globalTerminalDiv.scrollHeight;
            lastOutput = data;
        } else if (window.terminal) {
            // Use global terminal object if available
            console.log('Writing data to window.terminal:', data);
            window.terminal.write(data);
        } else {
            console.warn('No terminal available for data:', data);
            // Try to find terminal div by ID as fallback
            const termDiv = document.getElementById('terminal-content');
            if (termDiv) {
                console.log('Found terminal div by ID, writing data');
                termDiv.textContent += data;
                termDiv.scrollTop = termDiv.scrollHeight;
            }
        }
    });
    
    outputHandlersSetup = true;
    console.log('Terminal output handlers setup complete');
    showToast('Terminal output handlers connected', 'success');
}

function resetTerminalHandlers() {
    console.log('Resetting terminal handlers...');
    outputHandlersSetup = false;
    globalTerminalDiv = null;
    lastOutput = '';
}

// Wait for DOM to be ready, then initialize everything
document.addEventListener('DOMContentLoaded', () => {
    // Initialize Monaco Editor
    require(['vs/editor/editor.main'], function () {
        editor = monaco.editor.create(document.getElementById('editor'), {
            value: "// Welcome to Cursor IDE Clone\nconsole.log('Hello, World!');\n\n// Write your JavaScript code here\nconst greeting = 'This is working!';\nconsole.log(greeting);",
            language: 'javascript',
            theme: 'vs-dark',
            fontSize: 14,
            minimap: { enabled: true },
            automaticLayout: true,
            wordWrap: 'on'
        });

        // Initialize Terminal
        initializeTerminal();
        
        // Initialize UI after Monaco is ready
        initializeUI();
        
        // Only load initial file and refresh file list on first startup
        refreshFileList().then(() => {
            // Only load default file if no file is currently set
            if (!currentFile || currentFile === 'test.js') {
                loadDefaultFile();
            }
        });
        
        // Set up periodic check to ensure terminal handlers stay connected
        setInterval(() => {
            if (!outputHandlersSetup && (globalTerminalDiv || terminal)) {
                console.log('Terminal handlers disconnected, reconnecting...');
                if (globalTerminalDiv) {
                    setupTerminalOutputHandlers(globalTerminalDiv);
                } else if (terminal) {
                    setupTerminalOutputHandlers(null);
                }
            }
        }, 5000); // Check every 5 seconds
    });
});

function initializeTerminal() {
    console.log('Initializing terminal...');
    
    // Reset any existing terminal handlers
    resetTerminalHandlers();
    
    terminalContainer = document.getElementById('terminal');
    terminalContainer.innerHTML = '';
    
    // Check if xterm is available
    if (typeof Terminal !== 'undefined') {
        try {
            // Use xterm.js for proper terminal
            terminal = new Terminal({
                cols: 80,
                rows: 24,
                fontFamily: 'Consolas, "Courier New", monospace',
                fontSize: 14,
                theme: {
                    background: '#0c0c0c',
                    foreground: '#ffffff',
                    cursor: '#ffffff',
                    selection: '#ffffff44'
                },
                cursorBlink: true,
                scrollback: 1000
            });
            
            // Try to load FitAddon if available
            if (typeof FitAddon !== 'undefined') {
                const fit = new FitAddon.FitAddon();
                terminal.loadAddon(fit);
                
                terminal.open(terminalContainer);
                
                // Fit the terminal to container
                setTimeout(() => {
                    try {
                        fit.fit();
                        window.electronAPI.resizeTerminal(terminal.cols, terminal.rows);
                    } catch (e) {
                        console.log('Fit addon error:', e.message);
                    }
                }, 100);
            } else {
                terminal.open(terminalContainer);
            }
            
            // Handle input from terminal
            terminal.onData(data => {
                window.electronAPI.sendTerminalInput(data);
            });
            
            // Set up global terminal output handlers
            setupTerminalOutputHandlers(null);
            
            // Handle terminal clear
            window.electronAPI.onTerminalClear(() => {
                if (terminal) {
                    terminal.clear();
                    terminal.writeln('Terminal cleared');
                }
            });
            
            // Write welcome message
            terminal.writeln('Welcome to Cursor IDE Terminal');
            terminal.writeln('Ready for commands...');
            terminal.write('\r\n');
            
        } catch (error) {
            console.error('XTerm initialization error:', error);
            initializeFallbackTerminal();
        }
    } else {
        console.warn('XTerm.js not available, using fallback terminal');
        initializeFallbackTerminal();
    }
}

function initializeFallbackTerminal() {
    console.log('Initializing fallback terminal');
    
    // Create a simple terminal div (fallback)
    const terminalDiv = document.createElement('div');
    terminalDiv.id = 'terminal-content';
    terminalDiv.style.width = '100%';
    terminalDiv.style.height = '100%';
    terminalDiv.style.backgroundColor = '#0c0c0c';
    terminalDiv.style.color = '#ffffff';
    terminalDiv.style.fontFamily = 'Consolas, "Courier New", monospace';
    terminalDiv.style.fontSize = '14px';
    terminalDiv.style.padding = '12px';
    terminalDiv.style.overflowY = 'auto';
    terminalDiv.style.whiteSpace = 'pre-wrap';
    terminalDiv.style.outline = 'none';
    terminalDiv.style.lineHeight = '1.2';
    terminalDiv.contentEditable = false; // Make it read-only for output
    
    // Create input area
    const inputDiv = document.createElement('div');
    inputDiv.style.display = 'flex';
    inputDiv.style.alignItems = 'center';
    inputDiv.style.padding = '8px 12px';
    inputDiv.style.backgroundColor = '#1e1e1e';
    inputDiv.style.borderTop = '1px solid #333';
    
    const promptSpan = document.createElement('span');
    promptSpan.textContent = '> ';
    promptSpan.style.color = '#00ff00';
    promptSpan.style.fontFamily = 'Consolas, "Courier New", monospace';
    
    const inputField = document.createElement('input');
    inputField.type = 'text';
    inputField.style.flex = '1';
    inputField.style.border = 'none';
    inputField.style.backgroundColor = 'transparent';
    inputField.style.color = '#ffffff';
    inputField.style.fontFamily = 'Consolas, "Courier New", monospace';
    inputField.style.fontSize = '14px';
    inputField.style.outline = 'none';
    inputField.placeholder = 'Enter command...';
    
    inputDiv.appendChild(promptSpan);
    inputDiv.appendChild(inputField);
    
    // Clear container and add elements
    terminalContainer.innerHTML = '';
    terminalContainer.appendChild(terminalDiv);
    terminalContainer.appendChild(inputDiv);
    
    // Set up global terminal output handlers for fallback terminal
    setupTerminalOutputHandlers(terminalDiv);
    
    // Add input handling
    inputField.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const command = inputField.value.trim();
            
            if (command) {
                // Display command in terminal (only once)
                terminalDiv.textContent += `> ${command}\n`;
                terminalDiv.scrollTop = terminalDiv.scrollHeight;
                
                // Check for special commands
                if (command === 'help' || command === '?' || command === 'commands') {
                    terminalDiv.textContent += `Available Windows Commands:
  dir                  - List files and folders
  cls                  - Clear screen
  cd <folder>          - Change directory
  cd ..                - Go up one directory
  mkdir <name>         - Create folder
  rmdir <name>         - Delete empty folder
  rmdir /s <name>      - Delete folder and contents
  del <file>           - Delete file
  type <file>          - Show file contents
  copy <src> <dest>    - Copy file
  move <src> <dest>    - Move/rename file
  echo <text>          - Print text
  node <file.js>       - Run JavaScript file
  python <file.py>     - Run Python file
  
Type 'help' anytime to see this list again.

`;
                    terminalDiv.scrollTop = terminalDiv.scrollHeight;
                    inputField.value = '';
                    return;
                }
                
                // Check for common Unix commands and suggest Windows equivalents
                const windowsCommands = {
                    'ls': 'dir',
                    'clear': 'cls',
                    'rm': 'del',
                    'rm -rf': 'rmdir /s',
                    'cp': 'copy',
                    'mv': 'move',
                    'cat': 'type',
                    'pwd': 'cd',
                    'mkdir -p': 'mkdir'
                };
                
                // Check if user entered a Unix command
                const unixCmd = Object.keys(windowsCommands).find(unix => 
                    command.startsWith(unix + ' ') || command === unix
                );
                
                if (unixCmd) {
                    const windowsCmd = windowsCommands[unixCmd];
                    terminalDiv.textContent += `Tip: Use '${windowsCmd}' instead of '${unixCmd}' on Windows\n`;
                    terminalDiv.scrollTop = terminalDiv.scrollHeight;
                    
                    // Auto-correct common commands
                    if (command === unixCmd) {
                        window.electronAPI.sendTerminalInput(windowsCmd + '\r\n');
                        inputField.value = '';
                        return;
                    }
                }
                
                // Send command to backend (without displaying again)
                window.electronAPI.sendTerminalInput(command + '\r\n');
                
                // Clear input
                inputField.value = '';
            }
        } else if (e.key === 'ArrowUp') {
            // TODO: Add command history
            e.preventDefault();
        } else if (e.key === 'Tab') {
            // TODO: Add command completion
            e.preventDefault();
        }
    });
    
    // Handle terminal clear
    window.electronAPI.onTerminalClear(() => {
        terminalDiv.textContent = '';
        terminalDiv.textContent += 'Terminal cleared\n';
    });
    
    // Create terminal object for compatibility
    window.terminal = {
        write: (data) => {
            terminalDiv.textContent += data;
            terminalDiv.scrollTop = terminalDiv.scrollHeight;
        },
        writeln: (data) => {
            terminalDiv.textContent += data + '\n';
            terminalDiv.scrollTop = terminalDiv.scrollHeight;
        },
        clear: () => {
            terminalDiv.textContent = '';
        }
    };
    
    // Focus the input field
    setTimeout(() => {
        inputField.focus();
    }, 100);
    
    // Write welcome message
    window.terminal.writeln('Cursor IDE Terminal Ready');
    window.terminal.writeln('Type commands and press Enter...');
    window.terminal.writeln('');
}

function loadDefaultFile() {
    window.electronAPI.listFiles()
        .then(files => {
            if (files && files.length > 0) {
                const testFile = files.find(f => !f.isFolder && f.name === 'test.js');
                const firstFile = files.find(f => !f.isFolder);
                
                if (testFile) {
                    loadFile(testFile.path);
                    currentFile = testFile.path;
                } else if (firstFile) {
                    loadFile(firstFile.path);
                    currentFile = firstFile.path;
                } else {
                    const defaultContent = '// Welcome to Cursor IDE\nconsole.log("Hello, World!");';
                    if (editor) {
                        editor.setValue(defaultContent);
                        currentFile = 'untitled.js';
                        document.getElementById('filename').value = currentFile;
                    }
                }
            }
        })
        .catch(error => {
            console.error('Error loading default file:', error);
            const defaultContent = '// Welcome to Cursor IDE\nconsole.log("Hello, World!");';
            if (editor) {
                editor.setValue(defaultContent);
                currentFile = 'untitled.js';
                document.getElementById('filename').value = currentFile;
            }
        });
}

function initializeUI() {
    // DOM Elements
    const filenameInput = document.getElementById('filename');
    const runBtn = document.getElementById('runBtn');
    const refreshBtn = document.getElementById('refreshBtn');
    const newFileBtn = document.getElementById('newFileBtn');
    const newFolderBtn = document.getElementById('newFolderBtn');
    const clearBtn = document.getElementById('clearBtn');
    const newTerminalBtn = document.getElementById('newTerminalBtn');
    const fileExplorer = document.getElementById('file-explorer');

    // Verify all elements exist
    console.log('UI Elements found:');
    console.log('filenameInput:', !!filenameInput);
    console.log('runBtn:', !!runBtn);
    console.log('refreshBtn:', !!refreshBtn);
    console.log('newFileBtn:', !!newFileBtn);
    console.log('newFolderBtn:', !!newFolderBtn);
    console.log('clearBtn:', !!clearBtn);
    console.log('newTerminalBtn:', !!newTerminalBtn);
    console.log('fileExplorer:', !!fileExplorer);

    if (!filenameInput || !runBtn || !refreshBtn || !newFileBtn || !newFolderBtn || !clearBtn || !newTerminalBtn || !fileExplorer) {
        console.error('Critical UI elements not found!');
        console.error('Missing elements:');
        if (!filenameInput) console.error('- filenameInput');
        if (!runBtn) console.error('- runBtn');
        if (!refreshBtn) console.error('- refreshBtn');
        if (!newFileBtn) console.error('- newFileBtn');
        if (!newFolderBtn) console.error('- newFolderBtn');
        if (!clearBtn) console.error('- clearBtn');
        if (!newTerminalBtn) console.error('- newTerminalBtn');
        if (!fileExplorer) console.error('- fileExplorer');
        return;
    }

    console.log('All UI elements found, adding event listeners...');

    // Button Event Listeners - Note: Save button removed from UI
    
    runBtn.addEventListener('click', (e) => {
        e.preventDefault();
        console.log('Run button clicked!');
        console.log('Current file:', currentFile);
        console.log('Editor content:', editor ? editor.getValue() : 'No editor');
        runFile();
    });
    
    refreshBtn.addEventListener('click', (e) => {
        e.preventDefault();
        console.log('Refresh button clicked!');
        refreshFileList();
    });
    
    newFileBtn.addEventListener('click', (e) => {
        e.preventDefault();
        console.log('New File button clicked!');
        showNewFilePrompt('');
    });
    
    newFolderBtn.addEventListener('click', (e) => {
        e.preventDefault();
        console.log('New Folder button clicked!');
        showNewFolderPrompt('');
    });
    
    clearBtn.addEventListener('click', (e) => {
        e.preventDefault();
        console.log('Clear button clicked!');
        clearOutput();
    });
    
    newTerminalBtn.addEventListener('click', (e) => {
        e.preventDefault();
        console.log('New Terminal button clicked!');
        reinitializeTerminal();
    });

    console.log('All event listeners added successfully!');

    // Filename input change handler
    filenameInput.addEventListener('change', (e) => {
        const newFilename = e.target.value.trim();
        if (newFilename && newFilename !== currentFile) {
            // This will create a new file with the new name
            const content = editor ? editor.getValue() : '';
            window.electronAPI.saveFile(newFilename, content)
                .then((result) => {
                    if (result && result.success) {
                        currentFile = newFilename;
                        showToast(`File saved as: ${newFilename}`, 'success');
                        refreshFileList();
                    } else {
                        showToast(`Error saving file: ${result ? result.message : 'Unknown error'}`, 'error');
                        e.target.value = currentFile; // Reset to current filename
                    }
                })
                .catch(error => {
                    showToast(`Error saving file: ${error.message}`, 'error');
                    e.target.value = currentFile; // Reset to current filename
                });
        }
    });

    // File Explorer context menu handler
    fileExplorer.addEventListener('contextmenu', (e) => {
        if (e.target === fileExplorer || e.target.classList.contains('file-explorer')) {
            e.preventDefault();
            showSimpleContextMenu(e, { name: '', path: '', isFolder: true });
        }
    });

    // Global event listeners
    if (!window.uiInitialized) {
        document.addEventListener('contextmenu', (e) => {
            if (!e.target.closest('.file-explorer') && !e.target.closest('.file-item')) {
                e.preventDefault();
            }
        });

        document.addEventListener('click', closeContextMenu);
        
        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (e.ctrlKey && e.key === 's') {
                e.preventDefault();
                saveFile();
            }
            if (e.ctrlKey && e.key === 'r') {
                e.preventDefault();
                runFile();
            }
            if (e.ctrlKey && e.key.toLowerCase() === 'l') {
                e.preventDefault();
                toggleAIChat();
            }
            if (e.key === 'Escape') {
                closeContextMenu();
            }
        });
        
        window.uiInitialized = true;
    }
    
    // Initialize AI Chat
    initializeAIChat();
}

// Chat persistence functions
function saveChatHistory() {
    try {
        const output = document.getElementById('ai-chat-output');
        if (!output) return;
        
        // Extract all chat messages with their data
        const messages = [];
        const messageElements = output.querySelectorAll('.ai-chat-message');
        
        messageElements.forEach(messageDiv => {
            if (messageDiv.classList.contains('ai-chat-welcome')) {
                return; // Skip welcome messages
            }
            
            const message = {
                text: messageDiv.textContent,
                html: messageDiv.innerHTML,
                type: messageDiv.className.replace('ai-chat-message ', ''),
                timestamp: messageDiv.dataset.timestamp,
                sessionId: messageDiv.dataset.sessionId,
                language: messageDiv.dataset.language
            };
            messages.push(message);
        });
        
        localStorage.setItem('freeAIIDE_chatHistory', JSON.stringify(messages));
        console.log('Chat history saved:', messages.length, 'messages');
    } catch (error) {
        console.error('Error saving chat history:', error);
    }
}

function loadChatHistory() {
    try {
        const savedHistory = localStorage.getItem('freeAIIDE_chatHistory');
        if (!savedHistory) return;
        
        const output = document.getElementById('ai-chat-output');
        if (!output) return;
        
        const messages = JSON.parse(savedHistory);
        if (!Array.isArray(messages)) return;
        
        // Clear existing messages (except welcome message)
        const existingMessages = output.querySelectorAll('.ai-chat-message:not(.ai-chat-welcome)');
        existingMessages.forEach(msg => msg.remove());
        
        // Restore saved messages
        messages.forEach(message => {
            const messageDiv = document.createElement('div');
            messageDiv.className = `ai-chat-message ${message.type}`;
            messageDiv.innerHTML = message.html;
            
            // Restore metadata
            if (message.timestamp) messageDiv.dataset.timestamp = message.timestamp;
            if (message.sessionId) messageDiv.dataset.sessionId = message.sessionId;
            if (message.language) messageDiv.dataset.language = message.language;
            
            output.appendChild(messageDiv);
        });
        
        // Scroll to bottom
        output.scrollTop = output.scrollHeight;
        
        console.log('Chat history restored:', messages.length, 'messages');
        
        // Hide welcome message if we have chat history
        if (messages.length > 0) {
            const welcomeDiv = output.querySelector('.ai-chat-welcome');
            if (welcomeDiv) {
                welcomeDiv.style.display = 'none';
            }
        }
    } catch (error) {
        console.error('Error loading chat history:', error);
    }
}

function clearChatHistory() {
    try {
        localStorage.removeItem('freeAIIDE_chatHistory');
        const output = document.getElementById('ai-chat-output');
        if (output) {
            const messages = output.querySelectorAll('.ai-chat-message:not(.ai-chat-welcome)');
            messages.forEach(msg => msg.remove());
            
            // Show welcome message again
            const welcomeDiv = output.querySelector('.ai-chat-welcome');
            if (welcomeDiv) {
                welcomeDiv.style.display = 'block';
            }
        }
        console.log('Chat history cleared');
    } catch (error) {
        console.error('Error clearing chat history:', error);
    }
}

// AI Chat Functions
function initializeAIChat() {
    const aiChatSend = document.getElementById('ai-chat-send');
    const aiChatInput = document.getElementById('ai-chat-input');
    const aiChatClose = document.getElementById('ai-chat-close');
    const aiChatClear = document.getElementById('ai-chat-clear');
    
    if (!aiChatSend || !aiChatInput || !aiChatClose || !aiChatClear) {
        console.error('AI Chat elements not found!');
        return;
    }
    
    // Send button click
    aiChatSend.addEventListener('click', (e) => {
        e.preventDefault();
        sendAIMessage();
    });
    
    // Input textarea key handling
    aiChatInput.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.key === 'Enter') {
            e.preventDefault();
            sendAIMessage();
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            toggleAIChat();
        }
    });
    
    // Close button
    aiChatClose.addEventListener('click', (e) => {
        e.preventDefault();
        toggleAIChat();
    });
    
    // Clear chat history button
    aiChatClear.addEventListener('click', (e) => {
        e.preventDefault();
        clearChatHistory();
        showToast('Chat history cleared', 'info');
    });
    
    // Load chat history after a short delay to ensure DOM is ready
    setTimeout(() => {
        loadChatHistory();
    }, 100);
    
    console.log('AI Chat initialized successfully!');
}

function toggleAIChat() {
    const chatPanel = document.getElementById('ai-chat-panel');
    const mainContent = document.querySelector('.main-content');
    
    if (!chatPanel) {
        console.error('AI chat panel not found!');
        return;
    }
    
    const isHidden = chatPanel.classList.contains('hidden');
    
    if (isHidden) {
        // Open the AI panel
        chatPanel.classList.remove('hidden');
        
        // Adjust main content to make room for the panel
        if (mainContent) {
            mainContent.classList.add('ai-chat-open');
        }
        
        // Focus the input when opening
        const input = document.getElementById('ai-chat-input');
        if (input) {
            setTimeout(() => input.focus(), 300);
        }
        console.log('AI Chat opened');
    } else {
        // Close the AI panel
        chatPanel.classList.add('hidden');
        
        // Reset main content margin
        if (mainContent) {
            mainContent.classList.remove('ai-chat-open');
        }
        
        console.log('AI Chat closed');
    }
}

function sendAIMessage() {
    const input = document.getElementById('ai-chat-input');
    const sendBtn = document.getElementById('ai-chat-send');
    const output = document.getElementById('ai-chat-output');
    
    if (!input || !sendBtn || !output) {
        console.error('AI Chat elements not found!');
        return;
    }
    
    const prompt = input.value.trim();
    if (!prompt) {
        showToast('Please enter a message', 'error');
        return;
    }
    
    // Clear welcome message on first use
    const welcomeDiv = output.querySelector('.ai-chat-welcome');
    if (welcomeDiv) {
        welcomeDiv.remove();
    }
    
    // Add user message to chat
    addChatMessage(prompt, 'user');
    
    // Clear input and disable send button
    input.value = '';
    sendBtn.disabled = true;
    sendBtn.textContent = 'Sending...';
    
    // Get current code and file info
    const code = editor ? editor.getValue() : '';
    const activeFilePath = currentFile;
    
    // Call AI API
    askAI({ prompt, code, activeFilePath })
        .then(response => {
            console.log('AI Response received:', response);
            
            if (response && response.success) {
                // Add assistant message to chat with enhanced formatting
                addChatMessage(response.text, 'assistant', {
                    timestamp: response.timestamp,
                    sessionId: response.session_id,
                    language: response.language,
                    codeBlocks: response.codeBlocks
                });
                
                // If response contains code, offer to insert it
                if (response.code && response.code.trim()) {
                    insertAICode(response.code, response.filename || 'ai_generated.js');
                }
            } else {
                const errorMsg = response ? response.error : 'Unknown error occurred';
                addChatMessage(`Error: ${errorMsg}`, 'error');
            }
        })
        .catch(error => {
            console.error('AI request failed:', error);
            addChatMessage(`Error: ${error.message}`, 'error');
        })
        .finally(() => {
            // Re-enable send button
            sendBtn.disabled = false;
            sendBtn.textContent = 'Send';
        });
}

async function askAI(payload) {
    try {
        console.log('Calling AI with payload:', payload);
        const response = await window.electronAPI.askAI(payload);
        console.log('AI Response:', response);
        return response;
    } catch (error) {
        console.error('AI request error:', error);
        throw error;
    }
}

function addChatMessage(text, type = 'assistant', metadata = null) {
    const output = document.getElementById('ai-chat-output');
    if (!output) return;
    
    const messageDiv = document.createElement('div');
    messageDiv.className = `ai-chat-message ${type}`;
    
    // Add metadata if provided
    if (metadata) {
        if (metadata.timestamp) {
            messageDiv.dataset.timestamp = metadata.timestamp;
        }
        if (metadata.sessionId) {
            messageDiv.dataset.sessionId = metadata.sessionId;
        }
        if (metadata.language) {
            messageDiv.dataset.language = metadata.language;
        }
    }
    
    // Enhanced message formatting with code blocks support
    if (metadata && metadata.codeBlocks && metadata.codeBlocks.length > 0) {
        // Handle enhanced code blocks from backend
        let formattedText = text;
        
        metadata.codeBlocks.forEach((codeBlock, index) => {
            const codeHTML = `
                <div class="ai-code-block">
                    <div class="ai-code-header">
                        <span class="ai-code-language">${codeBlock.language || 'text'}</span>
                        <button class="ai-code-copy" onclick="copyCodeBlock(this)" title="Copy code">
                            📋 Copy
                        </button>
                    </div>
                    <pre><code class="language-${codeBlock.language || 'text'}">${escapeHtml(codeBlock.code)}</code></pre>
                </div>
            `;
            
            // Replace the code block marker with formatted HTML
            const marker = `\`\`\`${codeBlock.language || ''}\n${codeBlock.code}\n\`\`\``;
            formattedText = formattedText.replace(marker, `__CODE_BLOCK_${index}__`);
        });
        
        // Convert text to HTML
        let html = escapeHtml(formattedText).replace(/\n/g, '<br>');
        
        // Replace code block markers with actual HTML
        metadata.codeBlocks.forEach((codeBlock, index) => {
            const codeHTML = `
                <div class="ai-code-block">
                    <div class="ai-code-header">
                        <span class="ai-code-language">${codeBlock.language || 'text'}</span>
                        <button class="ai-code-copy" onclick="copyCodeBlock(this)" title="Copy code">
                            📋 Copy
                        </button>
                    </div>
                    <pre><code class="language-${codeBlock.language || 'text'}">${escapeHtml(codeBlock.code)}</code></pre>
                </div>
            `;
            html = html.replace(`__CODE_BLOCK_${index}__`, codeHTML);
        });
        
        messageDiv.innerHTML = html;
    } else if (text.includes('```')) {
        // Handle legacy code blocks (for backward compatibility)
        const parts = text.split(/(```[\s\S]*?```)/);
        let html = '';
        
        parts.forEach(part => {
            if (part.startsWith('```')) {
                const lines = part.slice(3, -3).split('\n');
                const language = lines[0].trim() || 'text';
                const codeContent = lines.slice(1).join('\n').trim();
                
                html += `
                    <div class="ai-code-block">
                        <div class="ai-code-header">
                            <span class="ai-code-language">${language}</span>
                            <button class="ai-code-copy" onclick="copyCodeBlock(this)" title="Copy code">
                                📋 Copy
                            </button>
                        </div>
                        <pre><code class="language-${language}">${escapeHtml(codeContent)}</code></pre>
                    </div>
                `;
            } else {
                html += escapeHtml(part).replace(/\n/g, '<br>');
            }
        });
        
        messageDiv.innerHTML = html;
    } else {
        // Plain text message
        messageDiv.innerHTML = escapeHtml(text).replace(/\n/g, '<br>');
    }
    
    // Add timestamp if available
    if (metadata && metadata.timestamp) {
        const timestampDiv = document.createElement('div');
        timestampDiv.className = 'ai-message-timestamp';
        timestampDiv.textContent = new Date(metadata.timestamp).toLocaleTimeString();
        messageDiv.appendChild(timestampDiv);
    }
    
    output.appendChild(messageDiv);
    output.scrollTop = output.scrollHeight;
    
    // Save chat history after adding new message
    saveChatHistory();
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Global function for copying code blocks
function copyCodeBlock(button) {
    const codeBlock = button.closest('.ai-code-block');
    if (!codeBlock) return;
    
    const codeElement = codeBlock.querySelector('code');
    if (!codeElement) return;
    
    const code = codeElement.textContent;
    
    // Copy to clipboard
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code)
            .then(() => {
                // Visual feedback
                const originalText = button.textContent;
                button.textContent = '✅ Copied!';
                button.style.color = '#4CAF50';
                
                setTimeout(() => {
                    button.textContent = originalText;
                    button.style.color = '';
                }, 2000);
            })
            .catch(err => {
                console.error('Failed to copy code:', err);
                showToast('Failed to copy code to clipboard', 'error');
            });
    } else {
        // Fallback for older browsers
        const textArea = document.createElement('textarea');
        textArea.value = code;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        textArea.style.top = '-999999px';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        
        try {
            document.execCommand('copy');
            const originalText = button.textContent;
            button.textContent = '✅ Copied!';
            button.style.color = '#4CAF50';
            
            setTimeout(() => {
                button.textContent = originalText;
                button.style.color = '';
            }, 2000);
        } catch (err) {
            console.error('Fallback copy failed:', err);
            showToast('Failed to copy code to clipboard', 'error');
        } finally {
            document.body.removeChild(textArea);
        }
    }
}

// Make copyCodeBlock available globally
window.copyCodeBlock = copyCodeBlock;

function insertAICode(code, filename) {
    if (!code || !code.trim()) return;
    
    // Determine if we should create a new file or append to current
    const shouldCreateNewFile = filename && filename !== currentFile;
    
    if (shouldCreateNewFile) {
        // Create new file in ai-processing folder
        const aiProcessingPath = `ai-processing/${filename}`;
        
        window.electronAPI.saveFile(aiProcessingPath, code)
            .then((result) => {
                if (result && result.success) {
                    showToast(`Created: ${filename}`, 'success');
                    refreshFileList().then(() => {
                        loadFile(aiProcessingPath);
                        currentFile = aiProcessingPath;
                        document.getElementById('filename').value = aiProcessingPath;
                    });
                } else {
                    showToast(`Error creating file: ${result ? result.message : 'Unknown error'}`, 'error');
                }
            })
            .catch(error => {
                console.error('Error creating AI file:', error);
                showToast(`Error creating file: ${error.message}`, 'error');
            });
    } else {
        // Append to current editor
        if (editor) {
            const currentCode = editor.getValue();
            const newCode = currentCode + '\n\n// AI Generated Code:\n' + code;
            editor.setValue(newCode);
            
            // Auto-save the file
            saveFile();
        }
    }
}

// File Management Functions
function loadFile(filename) {
    console.log('Attempting to load file:', filename);
    window.electronAPI.readFile(filename)
        .then(content => {
            if (editor) {
                editor.setValue(content);
                currentFile = filename;
                document.getElementById('filename').value = filename;
                
                // Set language based on file extension
                const extension = filename.split('.').pop().toLowerCase();
                let language = 'javascript';
                
                switch (extension) {
                    case 'js': language = 'javascript'; break;
                    case 'ts': language = 'typescript'; break;
                    case 'py': language = 'python'; break;
                    case 'html': language = 'html'; break;
                    case 'css': language = 'css'; break;
                    case 'json': language = 'json'; break;
                    case 'md': language = 'markdown'; break;
                    default: language = 'plaintext';
                }
                
                monaco.editor.setModelLanguage(editor.getModel(), language);
                showToast(`Loaded: ${filename}`, 'success');
            }
        })
        .catch(error => {
            console.error('Error loading file:', error);
            if (error.message.includes('ENOENT')) {
                console.log('File not found, creating default content');
                const defaultContent = '// Welcome to Cursor IDE\nconsole.log("Hello, World!");';
                if (editor) {
                    editor.setValue(defaultContent);
                    currentFile = filename;
                    document.getElementById('filename').value = filename;
                }
                showToast(`Created new file: ${filename}`, 'info');
            } else {
                showToast(`Error loading file: ${error.message}`, 'error');
            }
        });
}

function saveFile() {
    if (!editor) return;
    
    const content = editor.getValue();
    window.electronAPI.saveFile(currentFile, content)
        .then(() => {
            showToast(`Saved: ${currentFile}`, 'success');
        })
        .catch(error => {
            console.error('Error saving file:', error);
            showToast(`Error saving file: ${error.message}`, 'error');
        });
}

function runFile() {
    if (!currentFile) {
        showToast('No file selected', 'error');
        return;
    }
    
    console.log('Running file:', currentFile);
    
    // Ensure terminal output handlers are connected
    if (!outputHandlersSetup) {
        console.log('Terminal handlers not setup, reinitializing...');
        if (globalTerminalDiv) {
            setupTerminalOutputHandlers(globalTerminalDiv);
        } else if (terminal) {
            setupTerminalOutputHandlers(null);
        }
    }
    
    const code = editor.getValue();
    
    // Save the file first
    window.electronAPI.saveFile(currentFile, code)
        .then(() => {
            console.log('File saved, now running...');
            // Clear any previous output and show we're running
            if (window.terminal) {
                window.terminal.writeln('');
                window.terminal.writeln(`=== Running ${currentFile} ===`);
            } else if (terminal) {
                terminal.writeln('');
                terminal.writeln(`=== Running ${currentFile} ===`);
            } else {
                // Fallback: try to find terminal div directly
                const termDiv = document.getElementById('terminal-content');
                if (termDiv) {
                    termDiv.textContent += `\n=== Running ${currentFile} ===\n`;
                    termDiv.scrollTop = termDiv.scrollHeight;
                }
            }
            
            // Test terminal output connection
            testTerminalOutput();
            
            // Then run it using the backend handler
            return window.electronAPI.runFile(currentFile);
        })
        .then(result => {
            console.log('Run result received:', result);
            if (result && result.success) {
                console.log('File executed successfully');
                showToast('File executed successfully', 'success');
            } else {
                const errorMsg = result ? result.output : 'Unknown error';
                console.error('Execution error:', errorMsg);
                showToast('Execution failed', 'error');
                if (window.terminal) {
                    window.terminal.writeln(`ERROR: ${errorMsg}`);
                } else if (terminal) {
                    terminal.writeln(`ERROR: ${errorMsg}`);
                } else {
                    // Fallback: try to find terminal div directly
                    const termDiv = document.getElementById('terminal-content');
                    if (termDiv) {
                        termDiv.textContent += `ERROR: ${errorMsg}\n`;
                        termDiv.scrollTop = termDiv.scrollHeight;
                    }
                }
            }
        })
        .catch(error => {
            console.error('Run file error:', error);
            if (window.terminal) {
                window.terminal.writeln(`SYSTEM ERROR: ${error.message}`);
            } else if (terminal) {
                terminal.writeln(`SYSTEM ERROR: ${error.message}`);
            } else {
                // Fallback: try to find terminal div directly
                const termDiv = document.getElementById('terminal-content');
                if (termDiv) {
                    termDiv.textContent += `SYSTEM ERROR: ${error.message}\n`;
                    termDiv.scrollTop = termDiv.scrollHeight;
                }
            }
            showToast('Execution error', 'error');
        });
}

// Test function to check terminal output connectivity
function testTerminalOutput() {
    console.log('Testing terminal output connectivity...');
    console.log('Global terminal div:', globalTerminalDiv ? 'Found' : 'Not found');
    console.log('XTerm terminal:', terminal ? 'Found' : 'Not found');
    console.log('Window terminal:', window.terminal ? 'Found' : 'Not found');
    console.log('Output handlers setup:', outputHandlersSetup);
    
    // Try to write a test message
    const testMsg = '[TEST] Terminal output test message\n';
    
    if (globalTerminalDiv) {
        globalTerminalDiv.textContent += testMsg;
        globalTerminalDiv.scrollTop = globalTerminalDiv.scrollHeight;
        console.log('Test message sent to globalTerminalDiv');
    } else if (window.terminal) {
        window.terminal.write(testMsg);
        console.log('Test message sent to window.terminal');
    } else if (terminal) {
        terminal.write(testMsg);
        console.log('Test message sent to terminal');
    } else {
        console.warn('No terminal available for test message');
    }
}

function clearOutput() {
    if (window.terminal) {
        window.terminal.clear();
        window.terminal.writeln('Terminal cleared');
    }
}

function reinitializeTerminal() {
    window.electronAPI.reinitializeTerminal()
        .then((result) => {
            if (result && result.success) {
                showToast('Terminal reinitialized', 'success');
                // Reinitialize the frontend terminal
                setTimeout(() => {
                    initializeTerminal();
                }, 100);
            } else {
                showToast(`Error reinitializing terminal: ${result ? result.message : 'Unknown error'}`, 'error');
            }
        })
        .catch(error => {
            showToast(`Error reinitializing terminal: ${error.message}`, 'error');
        });
}

function refreshFileList() {
    const fileExplorer = document.getElementById('file-explorer');
    
    if (!fileExplorer) {
        console.error('File explorer element not found!');
        return Promise.reject(new Error('File explorer not found'));
    }
    
    return window.electronAPI.listFiles()
        .then(files => {
            fileExplorer.innerHTML = '';
            
            if (!files || files.length === 0) {
                const emptyMsg = document.createElement('div');
                emptyMsg.textContent = 'No files found';
                emptyMsg.style.padding = '10px';
                emptyMsg.style.color = '#666';
                fileExplorer.appendChild(emptyMsg);
                return files;
            }
            
            // Create a tree structure
            const tree = buildFileTree(files);
            renderFileTree(tree, fileExplorer, 0);
            return files;
        })
        .catch(error => {
            showToast(`Error listing files: ${error.message}`, 'error');
            return [];
        });
}

function buildFileTree(files) {
    const tree = [];
    const pathMap = new Map();
    
    // First, add all folders
    files.filter(f => f.isFolder).forEach(folder => {
        const item = {
            ...folder,
            children: []
        };
        tree.push(item);
        pathMap.set(folder.path, item);
    });
    
    // Then add files to their parent folders or root
    files.filter(f => !f.isFolder).forEach(file => {
        const pathParts = file.path.split('/');
        if (pathParts.length > 1) {
            // File is in a folder
            const folderPath = pathParts.slice(0, -1).join('/');
            const parentFolder = pathMap.get(folderPath);
            if (parentFolder) {
                parentFolder.children.push(file);
            } else {
                // Parent folder not found, add to root
                tree.push(file);
            }
        } else {
            // File is in root
            tree.push(file);
        }
    });
    
    return tree;
}

function renderFileTree(items, container, depth = 0) {
    items.forEach(item => {
        const fileItem = createFileItem(item, depth);
        container.appendChild(fileItem);
        
        // If it's a folder with children, render them too
        if (item.isFolder && item.children && item.children.length > 0) {
            renderFileTree(item.children, container, depth + 1);
        }
    });
}

function createFileItem(file, depth = 0) {
    const item = document.createElement('div');
    item.className = 'file-item';
    if (file.isFolder) {
        item.classList.add('folder');
    }
    
    // Add indentation for nested items
    if (depth > 0) {
        item.style.paddingLeft = `${8 + (depth * 20)}px`;
    }
    
    // Icon with better file type detection
    const icon = document.createElement('span');
    icon.className = 'icon';
    
    if (file.isFolder) {
        icon.textContent = '📁';
    } else {
        // File type icons
        const ext = file.name.split('.').pop().toLowerCase();
        switch (ext) {
            case 'js': icon.textContent = '🟨'; break;
            case 'ts': icon.textContent = '🔷'; break;
            case 'html': icon.textContent = '🌐'; break;
            case 'css': icon.textContent = '🎨'; break;
            case 'json': icon.textContent = '⚙️'; break;
            case 'md': icon.textContent = '📝'; break;
            case 'py': icon.textContent = '🐍'; break;
            default: icon.textContent = '📄';
        }
    }
    item.appendChild(icon);
    
    // Name
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = file.name;
    item.appendChild(name);
    
    // Store file data
    item.dataset.fileName = file.name;
    item.dataset.filePath = file.path;
    item.dataset.isFolder = file.isFolder;
    
    // Click to select/open
    item.addEventListener('click', (e) => {
        e.stopPropagation();
        selectFileItem(item);
        
        if (!file.isFolder) {
            loadFile(file.path);
        }
    });
    
    // Right-click context menu
    item.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        console.log('Right-click detected on:', file.name);
        selectFileItem(item);
        showSimpleContextMenu(e, file);
    });
    
    return item;
}

function selectFileItem(item) {
    // Remove previous selection
    document.querySelectorAll('.file-item.selected').forEach(el => {
        el.classList.remove('selected');
    });
    
    // Add selection to clicked item
    item.classList.add('selected');
    selectedFileItem = item;
}

function showSimpleContextMenu(event, file) {
    closeContextMenu();
    
    console.log('Creating context menu for:', file);
    
    contextMenu = document.createElement('div');
    contextMenu.className = 'context-menu';
    contextMenu.style.position = 'absolute';
    contextMenu.style.left = event.clientX + 'px';
    contextMenu.style.top = event.clientY + 'px';
    contextMenu.style.backgroundColor = '#252526';
    contextMenu.style.border = '1px solid #464647';
    contextMenu.style.borderRadius = '3px';
    contextMenu.style.padding = '4px 0';
    contextMenu.style.boxShadow = '0 2px 8px rgba(0,0,0,0.5)';
    contextMenu.style.zIndex = '1000';
    contextMenu.style.minWidth = '120px';
    
    // Create menu items
    const items = file.name ? [
        { text: '📝 Rename', action: () => showRenamePrompt(file) },
        { text: '🚀 Move', action: () => showMovePrompt(file) },
        { text: '🗑️ Delete', action: () => showDeleteConfirm(file) },
        { text: '📄 New File', action: () => showNewFilePrompt(file.isFolder ? file.path : '') },
        { text: '📁 New Folder', action: () => showNewFolderPrompt(file.isFolder ? file.path : '') }
    ] : [
        { text: '📄 New File', action: () => showNewFilePrompt('') },
        { text: '📁 New Folder', action: () => showNewFolderPrompt('') },
        { text: '🔄 Refresh', action: () => refreshFileList() }
    ];
    
    items.forEach(item => {
        const menuItem = document.createElement('div');
        menuItem.textContent = item.text;
        menuItem.style.padding = '6px 12px';
        menuItem.style.cursor = 'pointer';
        menuItem.style.color = '#cccccc';
        menuItem.style.fontSize = '13px';
        
        menuItem.addEventListener('mouseenter', () => {
            menuItem.style.backgroundColor = '#094771';
        });
        
        menuItem.addEventListener('mouseleave', () => {
            menuItem.style.backgroundColor = 'transparent';
        });
        
        menuItem.addEventListener('click', () => {
            item.action();
            closeContextMenu();
        });
        
        contextMenu.appendChild(menuItem);
    });
    
    document.body.appendChild(contextMenu);
}

function closeContextMenu() {
    if (contextMenu && contextMenu.parentNode) {
        contextMenu.parentNode.removeChild(contextMenu);
        contextMenu = null;
    }
}

function showToast(message, type = 'info') {
    console.log(`Toast (${type}): ${message}`);
    
    // Create visual toast
    const toast = document.createElement('div');
    toast.style.position = 'fixed';
    toast.style.top = '20px';
    toast.style.right = '20px';
    toast.style.padding = '12px 20px';
    toast.style.borderRadius = '4px';
    toast.style.color = 'white';
    toast.style.fontSize = '14px';
    toast.style.zIndex = '10000';
    toast.style.minWidth = '200px';
    toast.textContent = message;
    
    // Set color based on type
    switch (type) {
        case 'success':
            toast.style.backgroundColor = '#4CAF50';
            break;
        case 'error':
            toast.style.backgroundColor = '#f44336';
            break;
        case 'info':
        default:
            toast.style.backgroundColor = '#2196F3';
            break;
    }
    
    document.body.appendChild(toast);
    
    // Remove after 3 seconds
    setTimeout(() => {
        if (toast.parentNode) {
            toast.parentNode.removeChild(toast);
        }
    }, 3000);
}

// File operation functions
function showRenamePrompt(file) {
    console.log('showRenamePrompt called for:', file.name);
    
    // Create modal backdrop
    const modal = document.createElement('div');
    modal.style.position = 'fixed';
    modal.style.top = '0';
    modal.style.left = '0';
    modal.style.width = '100%';
    modal.style.height = '100%';
    modal.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
    modal.style.display = 'flex';
    modal.style.alignItems = 'center';
    modal.style.justifyContent = 'center';
    modal.style.zIndex = '10000';
    
    // Create modal content
    const modalContent = document.createElement('div');
    modalContent.style.backgroundColor = '#252526';
    modalContent.style.border = '1px solid #464647';
    modalContent.style.borderRadius = '6px';
    modalContent.style.padding = '20px';
    modalContent.style.minWidth = '300px';
    modalContent.style.color = '#cccccc';
    
    // Create title
    const title = document.createElement('h3');
    title.textContent = `Rename ${file.isFolder ? 'Folder' : 'File'}`;
    title.style.margin = '0 0 15px 0';
    title.style.color = '#ffffff';
    modalContent.appendChild(title);
    
    // Show current path
    const pathInfo = document.createElement('div');
    pathInfo.textContent = `Current: ${file.path}`;
    pathInfo.style.fontSize = '12px';
    pathInfo.style.color = '#858585';
    pathInfo.style.marginBottom = '10px';
    modalContent.appendChild(pathInfo);
    
    // Create input
    const input = document.createElement('input');
    input.type = 'text';
    input.value = file.name;
    input.placeholder = 'Enter new name...';
    input.style.width = '100%';
    input.style.padding = '8px 12px';
    input.style.border = '1px solid #464647';
    input.style.borderRadius = '3px';
    input.style.backgroundColor = '#1e1e1e';
    input.style.color = '#cccccc';
    input.style.fontSize = '14px';
    input.style.marginBottom = '15px';
    input.style.boxSizing = 'border-box';
    modalContent.appendChild(input);
    
    // Create button container
    const buttonContainer = document.createElement('div');
    buttonContainer.style.display = 'flex';
    buttonContainer.style.gap = '10px';
    buttonContainer.style.justifyContent = 'flex-end';
    
    // Create Cancel button
    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.padding = '8px 16px';
    cancelBtn.style.border = '1px solid #464647';
    cancelBtn.style.borderRadius = '3px';
    cancelBtn.style.backgroundColor = '#383838';
    cancelBtn.style.color = '#cccccc';
    cancelBtn.style.cursor = 'pointer';
    
    // Create Rename button
    const renameBtn = document.createElement('button');
    renameBtn.textContent = 'Rename';
    renameBtn.style.padding = '8px 16px';
    renameBtn.style.border = '1px solid #007ACC';
    renameBtn.style.borderRadius = '3px';
    renameBtn.style.backgroundColor = '#007ACC';
    renameBtn.style.color = '#ffffff';
    renameBtn.style.cursor = 'pointer';
    
    buttonContainer.appendChild(cancelBtn);
    buttonContainer.appendChild(renameBtn);
    modalContent.appendChild(buttonContainer);
    
    modal.appendChild(modalContent);
    document.body.appendChild(modal);
    
    // Focus the input and select filename without extension
    setTimeout(() => {
        input.focus();
        if (!file.isFolder && file.name.includes('.')) {
            const lastDotIndex = file.name.lastIndexOf('.');
            input.setSelectionRange(0, lastDotIndex);
        } else {
            input.select();
        }
    }, 100);
    
    // Function to close modal
    const closeModal = () => {
        if (modal.parentNode) {
            modal.parentNode.removeChild(modal);
        }
    };
    
    // Function to rename
    const rename = () => {
        const newName = input.value.trim();
        if (!newName) {
            showToast('Please enter a name', 'error');
            return;
        }
        
        if (newName === file.name) {
            closeModal();
            return;
        }
        
        // Validate name
        if (!/^[a-zA-Z0-9._-]+$/.test(newName.replace(/\.[a-zA-Z0-9]+$/, ''))) {
            showToast('Name can only contain letters, numbers, dots, hyphens, and underscores', 'error');
            return;
        }
        
        const parentPath = pathUtils.dirname(file.path);
        const newPath = pathUtils.join(parentPath, newName);
        
        console.log('Renaming from:', file.path, 'to:', newPath);
        
        window.electronAPI.renameFile(file.path, newPath)
            .then((result) => {
                console.log('Rename result:', result);
                if (result && result.success) {
                    showToast(`Renamed to: ${newName}`, 'success');
                    if (currentFile === file.path) {
                        currentFile = newPath;
                        document.getElementById('filename').value = newPath;
                    }
                    closeModal();
                    refreshFileList();
                } else {
                    showToast(`Error renaming: ${result ? result.message : 'Unknown error'}`, 'error');
                }
            })
            .catch(error => {
                console.error('Error renaming:', error);
                showToast(`Error renaming: ${error.message}`, 'error');
            });
    };
    
    // Event listeners
    cancelBtn.addEventListener('click', closeModal);
    renameBtn.addEventListener('click', rename);
    
    // Close on backdrop click
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });
    
    // Handle Enter and Escape keys
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            rename();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeModal();
        }
    });
}

function showDeleteConfirm(file) {
    console.log('showDeleteConfirm called for:', file.name);
    
    // Create modal backdrop
    const modal = document.createElement('div');
    modal.style.position = 'fixed';
    modal.style.top = '0';
    modal.style.left = '0';
    modal.style.width = '100%';
    modal.style.height = '100%';
    modal.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
    modal.style.display = 'flex';
    modal.style.alignItems = 'center';
    modal.style.justifyContent = 'center';
    modal.style.zIndex = '10000';
    
    // Create modal content
    const modalContent = document.createElement('div');
    modalContent.style.backgroundColor = '#252526';
    modalContent.style.border = '1px solid #464647';
    modalContent.style.borderRadius = '6px';
    modalContent.style.padding = '20px';
    modalContent.style.minWidth = '350px';
    modalContent.style.color = '#cccccc';
    
    // Create title
    const title = document.createElement('h3');
    title.textContent = `Delete ${file.isFolder ? 'Folder' : 'File'}`;
    title.style.margin = '0 0 15px 0';
    title.style.color = '#f48771'; // Warning color
    modalContent.appendChild(title);
    
    // Create warning message
    const message = document.createElement('div');
    message.innerHTML = file.isFolder ? 
        `Are you sure you want to delete the folder <strong>"${file.name}"</strong> and all its contents?<br><br>This action cannot be undone.` :
        `Are you sure you want to delete the file <strong>"${file.name}"</strong>?<br><br>This action cannot be undone.`;
    message.style.marginBottom = '20px';
    message.style.lineHeight = '1.4';
    modalContent.appendChild(message);
    
    // Show path
    const pathInfo = document.createElement('div');
    pathInfo.textContent = `Path: ${file.path}`;
    pathInfo.style.fontSize = '12px';
    pathInfo.style.color = '#858585';
    pathInfo.style.marginBottom = '20px';
    pathInfo.style.fontFamily = 'monospace';
    modalContent.appendChild(pathInfo);
    
    // Create button container
    const buttonContainer = document.createElement('div');
    buttonContainer.style.display = 'flex';
    buttonContainer.style.gap = '10px';
    buttonContainer.style.justifyContent = 'flex-end';
    
    // Create Cancel button
    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.padding = '8px 16px';
    cancelBtn.style.border = '1px solid #464647';
    cancelBtn.style.borderRadius = '3px';
    cancelBtn.style.backgroundColor = '#383838';
    cancelBtn.style.color = '#cccccc';
    cancelBtn.style.cursor = 'pointer';
    
    // Create Delete button
    const deleteBtn = document.createElement('button');
    deleteBtn.textContent = 'Delete';
    deleteBtn.style.padding = '8px 16px';
    deleteBtn.style.border = '1px solid #f48771';
    deleteBtn.style.borderRadius = '3px';
    deleteBtn.style.backgroundColor = '#f48771';
    deleteBtn.style.color = '#ffffff';
    deleteBtn.style.cursor = 'pointer';
    
    buttonContainer.appendChild(cancelBtn);
    buttonContainer.appendChild(deleteBtn);
    modalContent.appendChild(buttonContainer);
    
    modal.appendChild(modalContent);
    document.body.appendChild(modal);
    
    // Focus the cancel button by default (safer)
    setTimeout(() => {
        cancelBtn.focus();
    }, 100);
    
    // Function to close modal
    const closeModal = () => {
        if (modal.parentNode) {
            modal.parentNode.removeChild(modal);
        }
    };
    
    // Function to delete
    const deleteFile = () => {
        console.log('Deleting:', file.path);
        
        window.electronAPI.deleteFile(file.path)
            .then((result) => {
                console.log('Delete result:', result);
                if (result && result.success) {
                    showToast(`Deleted: ${file.name}`, 'success');
                    if (currentFile === file.path) {
                        // Try to load test.js or find any available file
                        window.electronAPI.listFiles().then(files => {
                            const availableFiles = files.filter(f => !f.isFolder);
                            if (availableFiles.length > 0) {
                                const nextFile = availableFiles.find(f => f.name === 'test.js') || availableFiles[0];
                                currentFile = nextFile.path;
                                document.getElementById('filename').value = currentFile;
                                loadFile(currentFile);
                            } else {
                                // No files left, create default content
                                currentFile = 'untitled.js';
                                document.getElementById('filename').value = currentFile;
                                if (editor) {
                                    editor.setValue('// Welcome to Cursor IDE\nconsole.log("Hello, World!");');
                                }
                            }
                        });
                    }
                    closeModal();
                    refreshFileList();
                } else {
                    showToast(`Error deleting: ${result ? result.message : 'Unknown error'}`, 'error');
                }
            })
            .catch(error => {
                console.error('Error deleting:', error);
                showToast(`Error deleting: ${error.message}`, 'error');
            });
    };
    
    // Event listeners
    cancelBtn.addEventListener('click', closeModal);
    deleteBtn.addEventListener('click', deleteFile);
    
    // Close on backdrop click
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });
    
    // Handle Enter and Escape keys
    document.addEventListener('keydown', function keyHandler(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            deleteFile();
            document.removeEventListener('keydown', keyHandler);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeModal();
            document.removeEventListener('keydown', keyHandler);
        }
    });
}

function showNewFilePrompt(parentPath = '') {
    console.log('showNewFilePrompt called with parentPath:', parentPath);
    
    // Create modal backdrop
    const modal = document.createElement('div');
    modal.style.position = 'fixed';
    modal.style.top = '0';
    modal.style.left = '0';
    modal.style.width = '100%';
    modal.style.height = '100%';
    modal.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
    modal.style.display = 'flex';
    modal.style.alignItems = 'center';
    modal.style.justifyContent = 'center';
    modal.style.zIndex = '10000';
    
    // Create modal content
    const modalContent = document.createElement('div');
    modalContent.style.backgroundColor = '#252526';
    modalContent.style.border = '1px solid #464647';
    modalContent.style.borderRadius = '6px';
    modalContent.style.padding = '20px';
    modalContent.style.minWidth = '300px';
    modalContent.style.color = '#cccccc';
    
    // Create title
    const title = document.createElement('h3');
    title.textContent = 'Create New File';
    title.style.margin = '0 0 15px 0';
    title.style.color = '#ffffff';
    modalContent.appendChild(title);
    
    // Create input
    const input = document.createElement('input');
    input.type = 'text';
    input.value = 'newfile.js';
    input.placeholder = 'Enter file name...';
    input.style.width = '100%';
    input.style.padding = '8px 12px';
    input.style.border = '1px solid #464647';
    input.style.borderRadius = '3px';
    input.style.backgroundColor = '#1e1e1e';
    input.style.color = '#cccccc';
    input.style.fontSize = '14px';
    input.style.marginBottom = '15px';
    input.style.boxSizing = 'border-box';
    modalContent.appendChild(input);
    
    // Create button container
    const buttonContainer = document.createElement('div');
    buttonContainer.style.display = 'flex';
    buttonContainer.style.gap = '10px';
    buttonContainer.style.justifyContent = 'flex-end';
    
    // Create Cancel button
    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.padding = '8px 16px';
    cancelBtn.style.border = '1px solid #464647';
    cancelBtn.style.borderRadius = '3px';
    cancelBtn.style.backgroundColor = '#383838';
    cancelBtn.style.color = '#cccccc';
    cancelBtn.style.cursor = 'pointer';
    
    // Create Create button
    const createBtn = document.createElement('button');
    createBtn.textContent = 'Create';
    createBtn.style.padding = '8px 16px';
    createBtn.style.border = '1px solid #007ACC';
    createBtn.style.borderRadius = '3px';
    createBtn.style.backgroundColor = '#007ACC';
    createBtn.style.color = '#ffffff';
    createBtn.style.cursor = 'pointer';
    
    buttonContainer.appendChild(cancelBtn);
    buttonContainer.appendChild(createBtn);
    modalContent.appendChild(buttonContainer);
    
    modal.appendChild(modalContent);
    document.body.appendChild(modal);
    
    // Focus the input and select all text
    setTimeout(() => {
        input.focus();
        input.select();
    }, 100);
    
    // Function to close modal
    const closeModal = () => {
        if (modal.parentNode) {
            modal.parentNode.removeChild(modal);
        }
    };
    
    // Function to create file
    const createFile = () => {
        const filename = input.value.trim();
        if (!filename) {
            showToast('Please enter a file name', 'error');
            return;
        }
        
        console.log('Creating file:', filename, 'in path:', parentPath);
        const fullPath = pathUtils.join(parentPath, filename);
        console.log('Full path will be:', fullPath);
        
        // Default content based on file extension
        let defaultContent = '// New file\nconsole.log("Hello World");';
        const ext = filename.split('.').pop()?.toLowerCase();
        
        switch (ext) {
            case 'html':
                defaultContent = '<!DOCTYPE html>\n<html>\n<head>\n    <title>New HTML File</title>\n</head>\n<body>\n    <h1>Hello World!</h1>\n</body>\n</html>';
                break;
            case 'css':
                defaultContent = '/* New CSS File */\nbody {\n    font-family: Arial, sans-serif;\n}';
                break;
            case 'py':
                defaultContent = '# New Python file\nprint("Hello World!")';
                break;
            case 'json':
                defaultContent = '{\n    "name": "example",\n    "version": "1.0.0"\n}';
                break;
            case 'md':
                defaultContent = '# New Markdown File\n\nThis is a new markdown file.';
                break;
        }
        
        window.electronAPI.saveFile(fullPath, defaultContent)
            .then((result) => {
                console.log('Save file result:', result);
                if (result && result.success) {
                    showToast(`Created file: ${filename}`, 'success');
                    closeModal();
                    refreshFileList().then(() => {
                        loadFile(fullPath);
                        currentFile = fullPath;
                        document.getElementById('filename').value = fullPath;
                    });
                } else {
                    showToast(`Error creating file: ${result ? result.message : 'Unknown error'}`, 'error');
                }
            })
            .catch(error => {
                console.error('Error creating file:', error);
                showToast(`Error creating file: ${error.message}`, 'error');
            });
    };
    
    // Event listeners
    cancelBtn.addEventListener('click', closeModal);
    createBtn.addEventListener('click', createFile);
    
    // Close on backdrop click
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });
    
    // Handle Enter and Escape keys
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            createFile();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeModal();
        }
    });
}

function showNewFolderPrompt(parentPath = '') {
    console.log('showNewFolderPrompt called with parentPath:', parentPath);
    
    // Create modal backdrop
    const modal = document.createElement('div');
    modal.style.position = 'fixed';
    modal.style.top = '0';
    modal.style.left = '0';
    modal.style.width = '100%';
    modal.style.height = '100%';
    modal.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
    modal.style.display = 'flex';
    modal.style.alignItems = 'center';
    modal.style.justifyContent = 'center';
    modal.style.zIndex = '10000';
    
    // Create modal content
    const modalContent = document.createElement('div');
    modalContent.style.backgroundColor = '#252526';
    modalContent.style.border = '1px solid #464647';
    modalContent.style.borderRadius = '6px';
    modalContent.style.padding = '20px';
    modalContent.style.minWidth = '300px';
    modalContent.style.color = '#cccccc';
    
    // Create title
    const title = document.createElement('h3');
    title.textContent = 'Create New Folder';
    title.style.margin = '0 0 15px 0';
    title.style.color = '#ffffff';
    modalContent.appendChild(title);
    
    // Show parent path if exists
    if (parentPath) {
        const pathInfo = document.createElement('div');
        pathInfo.textContent = `Creating in: ${parentPath || 'root'}`;
        pathInfo.style.fontSize = '12px';
        pathInfo.style.color = '#858585';
        pathInfo.style.marginBottom = '10px';
        modalContent.appendChild(pathInfo);
    }
    
    // Create input
    const input = document.createElement('input');
    input.type = 'text';
    input.value = 'new-folder';
    input.placeholder = 'Enter folder name...';
    input.style.width = '100%';
    input.style.padding = '8px 12px';
    input.style.border = '1px solid #464647';
    input.style.borderRadius = '3px';
    input.style.backgroundColor = '#1e1e1e';
    input.style.color = '#cccccc';
    input.style.fontSize = '14px';
    input.style.marginBottom = '15px';
    input.style.boxSizing = 'border-box';
    modalContent.appendChild(input);
    
    // Create button container
    const buttonContainer = document.createElement('div');
    buttonContainer.style.display = 'flex';
    buttonContainer.style.gap = '10px';
    buttonContainer.style.justifyContent = 'flex-end';
    
    // Create Cancel button
    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.padding = '8px 16px';
    cancelBtn.style.border = '1px solid #464647';
    cancelBtn.style.borderRadius = '3px';
    cancelBtn.style.backgroundColor = '#383838';
    cancelBtn.style.color = '#cccccc';
    cancelBtn.style.cursor = 'pointer';
    
    // Create Create button
    const createBtn = document.createElement('button');
    createBtn.textContent = 'Create Folder';
    createBtn.style.padding = '8px 16px';
    createBtn.style.border = '1px solid #007ACC';
    createBtn.style.borderRadius = '3px';
    createBtn.style.backgroundColor = '#007ACC';
    createBtn.style.color = '#ffffff';
    createBtn.style.cursor = 'pointer';
    
    buttonContainer.appendChild(cancelBtn);
    buttonContainer.appendChild(createBtn);
    modalContent.appendChild(buttonContainer);
    
    modal.appendChild(modalContent);
    document.body.appendChild(modal);
    
    // Focus the input and select all text
    setTimeout(() => {
        input.focus();
        input.select();
    }, 100);
    
    // Function to close modal
    const closeModal = () => {
        if (modal.parentNode) {
            modal.parentNode.removeChild(modal);
        }
    };
    
    // Function to create folder
    const createFolder = () => {
        const foldername = input.value.trim();
        if (!foldername) {
            showToast('Please enter a folder name', 'error');
            return;
        }
        
        // Validate folder name (no special characters that would break paths)
        if (!/^[a-zA-Z0-9._-]+$/.test(foldername)) {
            showToast('Folder name can only contain letters, numbers, dots, hyphens, and underscores', 'error');
            return;
        }
        
        console.log('Creating folder:', foldername, 'in path:', parentPath);
        const fullPath = pathUtils.join(parentPath, foldername);
        console.log('Full folder path will be:', fullPath);
        
        window.electronAPI.createFolder(fullPath)
            .then((result) => {
                console.log('Create folder result:', result);
                if (result && result.success) {
                    showToast(`Created folder: ${foldername}`, 'success');
                    closeModal();
                    refreshFileList();
                } else {
                    showToast(`Error creating folder: ${result ? result.message : 'Unknown error'}`, 'error');
                }
            })
            .catch(error => {
                console.error('Error creating folder:', error);
                showToast(`Error creating folder: ${error.message}`, 'error');
            });
    };
    
    // Event listeners
    cancelBtn.addEventListener('click', closeModal);
    createBtn.addEventListener('click', createFolder);
    
    // Close on backdrop click
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });
    
    // Handle Enter and Escape keys
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            createFolder();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeModal();
        }
    });
}

function showMovePrompt(file) {
    const currentPath = file.path;
    const newPath = prompt(`Move "${file.name}" to new path:`, currentPath);
    if (newPath && newPath !== currentPath && newPath.trim()) {
        window.electronAPI.renameFile(currentPath, newPath.trim())
            .then((result) => {
                if (result && result.success) {
                    showToast(`Moved to: ${newPath}`, 'success');
                    if (currentFile === currentPath) {
                        currentFile = newPath.trim();
                        document.getElementById('filename').value = currentFile;
                    }
                    refreshFileList();
                } else {
                    showToast(`Error moving: ${result ? result.message : 'Unknown error'}`, 'error');
                }
            })
            .catch(error => {
                showToast(`Error moving: ${error.message}`, 'error');
            });
    }
}
