#!/usr/bin/env python3
"""
AI Processing Backend for Cursor IDE Clone
Scalable backend to handle AI requests from the UI
"""

import os
import sys
import json
import argparse
import logging
from datetime import datetime
from dotenv  import load_dotenv

# Import our Groq API handler
from groq_api import call_groq_api

# Load environment variables
load_dotenv()

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('ai_backend.log'),
        logging.StreamHandler(sys.stderr)  # Log to stderr so stdout is clean for JSON
    ]
)

logger = logging.getLogger(__name__)

class AIBackend:
    """
    AI Processing Backend
    Handles all AI-related operations for the IDE
    """
    
    def __init__(self):
        self.session_id = datetime.now().strftime("%Y%m%d_%H%M%S")
        logger.info(f"AI Backend initialized - Session: {self.session_id}")
        
        # Validate environment
        if not os.getenv('GROQ_API_KEY'):
            logger.error("GROQ_API_KEY not found in environment")
            raise ValueError("GROQ_API_KEY not configured")
    
    def process_chat_request(self, request_data):
        """
        Process a chat request from the UI
        
        Args:
            request_data (dict): Request containing prompt, code, and context
            
        Returns:
            dict: Formatted response for UI
        """
        try:
            logger.info(f"Processing chat request: {request_data.get('prompt', '')[:50]}...")
            
            # Extract request data
            prompt = request_data.get('prompt', '')
            code = request_data.get('code', '')
            active_file = request_data.get('activeFilePath', 'untitled')
            
            if not prompt:
                return self._error_response("No prompt provided")
            
            # Call Groq API
            api_result = call_groq_api(prompt, code, active_file)
            
            if not api_result['success']:
                logger.error(f"API call failed: {api_result['error']}")
                return self._error_response(api_result['error'])
            
            # Format response for UI
            response = self._format_ui_response(api_result)
            logger.info("Chat request processed successfully")
            
            return response
            
        except Exception as e:
            logger.error(f"Error processing chat request: {str(e)}")
            return self._error_response(f"Internal error: {str(e)}")
    
    def _format_ui_response(self, api_result):
        """
        Format the API response for the UI chatbox
        
        Args:
            api_result (dict): Result from Groq API
            
        Returns:
            dict: Formatted response for UI
        """
        response = {
            'success': True,
            'timestamp': datetime.now().isoformat(),
            'session_id': self.session_id,
            'data': {
                'text': api_result['text'],
                'hasCode': bool(api_result.get('code')),
                'code': api_result.get('code'),
                'filename': api_result.get('filename', 'ai_generated.txt'),
                'language': self._detect_language(api_result.get('filename', '')),
                'codeBlocks': self._extract_code_blocks(api_result['text'])
            }
        }
        
        return response
    
    def _detect_language(self, filename):
        """Detect programming language from filename"""
        extension_map = {
            '.py': 'python',
            '.js': 'javascript',
            '.ts': 'typescript',
            '.html': 'html',
            '.css': 'css',
            '.json': 'json',
            '.md': 'markdown',
            '.java': 'java',
            '.cpp': 'cpp',
            '.c': 'c',
            '.go': 'go',
            '.rs': 'rust',
            '.php': 'php'
        }
        
        ext = os.path.splitext(filename)[1].lower()
        return extension_map.get(ext, 'text')
    
    def _extract_code_blocks(self, text):
        """Extract all code blocks from the text for UI highlighting"""
        import re
        
        # Pattern to match code blocks with optional language identifier
        pattern = r'```(\w+)?\n(.*?)```'
        matches = re.findall(pattern, text, re.DOTALL)
        
        code_blocks = []
        for lang, code in matches:
            # Clean up the code - remove leading/trailing whitespace
            cleaned_code = code.strip()
            
            # If no language was specified, try to detect it
            language = lang or 'text'
            
            # Skip empty code blocks
            if cleaned_code:
                code_blocks.append({
                    'language': language,
                    'code': cleaned_code
                })
        
        return code_blocks
    
    def _error_response(self, error_message):
        """Create standardized error response"""
        return {
            'success': False,
            'timestamp': datetime.now().isoformat(),
            'session_id': self.session_id,
            'error': error_message
        }
    
    def health_check(self):
        """Health check for the backend"""
        try:
            # Check if API key is available
            api_key = os.getenv('GROQ_API_KEY')
            if not api_key:
                return self._error_response("GROQ_API_KEY not configured")
            
            # Basic API connectivity test (without making actual API call)
            return {
                'success': True,
                'timestamp': datetime.now().isoformat(),
                'session_id': self.session_id,
                'status': 'healthy',
                'data': {
                    'api_configured': bool(api_key),
                    'model': os.getenv('LLM_MODEL', 'llama3-70b-8192'),
                    'provider': os.getenv('LLM_PROVIDER', 'groq')
                }
            }
        except Exception as e:
            return self._error_response(f"Health check failed: {str(e)}")

def main():
    """
    Main entry point for the backend
    Supports different operation modes for scalability
    """
    parser = argparse.ArgumentParser(description='AI Processing Backend')
    parser.add_argument('--mode', default='single', choices=['single', 'server', 'health'],
                       help='Operation mode: single (one request), server (continuous), health (check)')
    parser.add_argument('--prompt', help='Prompt for single mode')
    parser.add_argument('--code', default='', help='Current code for single mode')
    parser.add_argument('--file', default='untitled', help='Active file path for single mode')
    parser.add_argument('--port', type=int, default=8000, help='Port for server mode')
    
    args = parser.parse_args()
    
    try:
        backend = AIBackend()
        
        if args.mode == 'health':
            # Health check mode
            result = backend.health_check()
            print(json.dumps(result, indent=2))
            
        elif args.mode == 'single':
            # Single request mode (current usage)
            if not args.prompt:
                # Read from stdin if no prompt provided
                try:
                    input_data = json.loads(sys.stdin.read())
                    request_data = input_data
                except (json.JSONDecodeError, EOFError):
                    # Fallback to command line args
                    request_data = {
                        'prompt': args.prompt or input("Enter prompt: "),
                        'code': args.code,
                        'activeFilePath': args.file
                    }
            else:
                request_data = {
                    'prompt': args.prompt,
                    'code': args.code,
                    'activeFilePath': args.file
                }
            
            result = backend.process_chat_request(request_data)
            print(json.dumps(result, indent=2))
            
        elif args.mode == 'server':
            # Future: HTTP server mode for scaling
            logger.info(f"Server mode not implemented yet. Port: {args.port}")
            print(json.dumps({
                'success': False,
                'error': 'Server mode not implemented yet. Use single mode for now.'
            }))
            
    except Exception as e:
        logger.error(f"Fatal error: {str(e)}")
        error_response = {
            'success': False,
            'timestamp': datetime.now().isoformat(),
            'error': f"Fatal error: {str(e)}"
        }
        print(json.dumps(error_response, indent=2))
        sys.exit(1)

if __name__ == '__main__':
    main()
