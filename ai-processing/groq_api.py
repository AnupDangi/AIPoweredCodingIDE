#!/usr/bin/env python3
"""
Groq API Handler with Two-Stage LLM System
Stage 1: Generate response based on user intent
Stage 2: Format response for file operations if needed
"""

import os
import sys
import json
import requests
import re
import logging
from datetime import datetime
from dotenv import load_dotenv
from prompt import process_user_input, create_second_stage_prompt_from_response

# Load environment variables
load_dotenv()

# Setup logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('ai_backend.log', encoding='utf-8'),
        logging.StreamHandler(sys.stderr)
    ]
)
logger = logging.getLogger(__name__)

def call_groq_api_stage(system_prompt, user_prompt, model="llama-3.3-70b-versatile"):
    """
    Make a single API call to Groq
    
    Args:
        system_prompt (str): System prompt for the LLM
        user_prompt (str): User's message
        model (str): Model to use
        
    Returns:
        dict: API response or error
    """
    try:
        logger.info(f"Starting API call to Groq with model: {model}")
        logger.debug(f"System prompt length: {len(system_prompt)} chars")
        logger.debug(f"User prompt length: {len(user_prompt)} chars")
        
        # Get API key
        api_key = os.getenv('GROQ_API_KEY')
        if not api_key:
            logger.error("GROQ_API_KEY not found in environment variables")
            return {
                'success': False,
                'error': 'GROQ_API_KEY not found in environment variables'
            }
        
        # API endpoint and headers
        url = 'https://api.groq.com/openai/v1/chat/completions'
        headers = {
            'Authorization': f'Bearer {api_key[:10]}...{api_key[-4:]}',  # Partially masked for logging
            'Content-Type': 'application/json'
        }
        
        # Request payload
        payload = {
            'model': model,
            'messages': [
                {'role': 'system', 'content': system_prompt},
                {'role': 'user', 'content': user_prompt}
            ],
            'max_tokens': 2048,
            'temperature': 0.3
        }
        
        logger.info(f"Making API request to {url}")
        start_time = datetime.now()
        response = requests.post(url, headers={'Authorization': f'Bearer {api_key}', 'Content-Type': 'application/json'}, json=payload, timeout=30)
        end_time = datetime.now()
        
        request_duration = (end_time - start_time).total_seconds()
        logger.info(f"API request completed in {request_duration:.2f} seconds")
        
        if not response.ok:
            logger.error(f"API Error: {response.status_code} - {response.text}")
            return {
                'success': False,
                'error': f'API Error: {response.status_code} - {response.text}'
            }
        
        data = response.json()
        
        if not data.get('choices') or not data['choices'][0].get('message'):
            logger.error("Invalid response format from API")
            return {
                'success': False,
                'error': 'Invalid response format from API'
            }
        
        response_content = data['choices'][0]['message']['content']
        logger.info(f"API call successful, response length: {len(response_content)} chars")
        logger.debug(f"Response preview: {response_content[:200]}...")
        
        return {
            'success': True,
            'content': response_content
        }
        
    except requests.exceptions.Timeout:
        logger.error("API request timed out")
        return {
            'success': False,
            'error': 'API request timed out. Please try again.'
        }
    except requests.exceptions.RequestException as e:
        logger.error(f"Network error: {str(e)}")
        return {
            'success': False,
            'error': f'Network error: {str(e)}'
        }
    except Exception as e:
        logger.error(f"Unexpected error in API call: {str(e)}")
        return {
            'success': False,
            'error': f'Unexpected error: {str(e)}'
        }

def extract_code_blocks(response_text):
    """
    Extract code blocks from markdown-formatted response
    """
    code_block_pattern = r'```(?:\w+)?\n?(.*?)```'
    code_blocks = re.findall(code_block_pattern, response_text, re.DOTALL)
    
    if code_blocks:
        # Return the first significant code block
        for block in code_blocks:
            cleaned_block = block.strip()
            if cleaned_block and len(cleaned_block) > 10:
                return cleaned_block
    return None

def determine_filename_from_llm_response(response_text, extracted_code):
    """
    Determine filename based on LLM response hints and basic code detection
    The LLM is instructed to mention the programming language in its response
    """
    if not extracted_code:
        return 'ai_response.txt'
    
    # Check response text for language mentions (LLM is instructed to include these)
    response_lower = response_text.lower()
    language_hints = {
        '.py': ['python'],
        '.rs': ['rust'], 
        '.js': ['javascript'],
        '.ts': ['typescript'],
        '.java': ['java'],
        '.cpp': ['c++'],
        '.c': ['c language', ' c '],
        '.go': ['go', 'golang'],
        '.php': ['php'],
        '.rb': ['ruby'],
        '.html': ['html'],
        '.css': ['css'],
        '.sql': ['sql'],
        '.sh': ['bash', 'shell script']
    }
    
    # Look for explicit language mentions in the response
    for ext, hints in language_hints.items():
        for hint in hints:
            if hint in response_lower:
                logger.info(f"Detected language from response text: {hint} -> {ext}")
                return f'ai_generated{ext}'
    
    # Basic fallback detection for common patterns
    if 'def ' in extracted_code and 'import' in extracted_code:
        return 'ai_generated.py'
    elif ('function' in extracted_code or 'const ' in extracted_code or 'let ' in extracted_code):
        return 'ai_generated.js'
    elif 'fn main()' in extracted_code or 'println!' in extracted_code:
        return 'ai_generated.rs'
    elif 'public class' in extracted_code and 'System.out' in extracted_code:
        return 'ai_generated.java'
    
    logger.info("No specific language detected, defaulting to .txt")
    return 'ai_generated.txt'

def call_groq_api(prompt, code="", active_file_path="untitled"):
    """
    Two-stage LLM system for handling user requests
    
    Args:
        prompt (str): User's prompt/question
        code (str): Current code in editor
        active_file_path (str): Current file path
        
    Returns:
        dict: Response with success status, text, code, filename, and file operations
    """
    session_id = datetime.now().strftime("%Y%m%d_%H%M%S")
    logger.info(f"Starting two-stage LLM processing - Session: {session_id}")
    logger.info(f"User prompt: '{prompt[:100]}{'...' if len(prompt) > 100 else ''}'")
    logger.info(f"Code length: {len(code)} chars, Active file: {active_file_path}")
    
    try:
        # Get workspace path (cursor-app/workspace)
        workspace_path = os.path.join(os.path.dirname(__file__), '..', 'cursor-app', 'workspace')
        workspace_path = os.path.abspath(workspace_path)
        
        logger.info(f"Workspace path: {workspace_path}")
        
        # Stage 1: Process user input and get first stage prompt
        logger.info("Processing user input to determine intent...")
        first_stage_prompt, needs_second_stage, operation_type, directory_structure = process_user_input(
            prompt, code, active_file_path, workspace_path
        )
        
        logger.info(f"Intent analysis complete: Operation type='{operation_type}', Needs second stage={needs_second_stage}")
        
        # Stage 1: Get response from first LLM
        logger.info("Starting Stage 1: First LLM call")
        user_message = f"""Current code in editor:
```
{code}
```

User request: {prompt}"""
        
        first_response = call_groq_api_stage(first_stage_prompt, user_message)
        
        if not first_response['success']:
            logger.error(f"Stage 1 failed: {first_response['error']}")
            return first_response
        
        first_content = first_response['content']
        logger.info("Stage 1 completed successfully")
        
        # Extract code from first response (for simple responses)
        extracted_code = extract_code_blocks(first_content)
        suggested_filename = determine_filename_from_llm_response(first_content, extracted_code)
        
        if extracted_code:
            logger.info(f"Code block extracted, suggested filename: {suggested_filename}")
        else:
            logger.info("No code blocks found in response")
        
        # If no second stage needed, return first response
        if not needs_second_stage:
            logger.info("Two-stage processing complete - simple response returned")
            return {
                'success': True,
                'text': first_content,
                'code': extracted_code,
                'filename': suggested_filename,
                'file_operations': None,  # No file operations for simple responses
                'needs_file_operations': False
            }
        
        # Stage 2: Call second LLM for file operations formatting
        logger.info("Starting Stage 2: File operations formatting")
        
        second_stage_prompt = create_second_stage_prompt_from_response(
            first_content, prompt, operation_type, directory_structure
        )
        
        second_response = call_groq_api_stage(second_stage_prompt, "Format the response for file operations as specified.")
        
        if not second_response['success']:
            # If second stage fails, return first stage response
            logger.warning(f"Stage 2 failed: {second_response.get('error', 'Unknown error')}, falling back to Stage 1 response")
            return {
                'success': True,
                'text': first_content,
                'code': extracted_code,
                'filename': suggested_filename,
                'file_operations': None,
                'needs_file_operations': False
            }
        
        # Parse second stage response (should be JSON)
        logger.info("Parsing Stage 2 response for file operations")
        try:
            second_content = second_response['content']
            # Try to extract JSON from response
            if second_content.strip().startswith('{'):
                file_ops_data = json.loads(second_content)
                logger.info("Successfully parsed JSON from Stage 2 response")
            else:
                # Extract JSON from markdown code block
                json_match = re.search(r'```(?:json)?\n?(.*?)```', second_content, re.DOTALL)
                if json_match:
                    file_ops_data = json.loads(json_match.group(1))
                    logger.info("Successfully extracted and parsed JSON from code block")
                else:
                    raise ValueError("No JSON found in second stage response")
            
            file_operations = file_ops_data.get('file_operations', [])
            logger.info(f"Two-stage processing complete - {len(file_operations)} file operations identified")
            
            return {
                'success': True,
                'text': file_ops_data.get('response_text', first_content),
                'code': extracted_code,
                'filename': suggested_filename,
                'file_operations': file_operations,
                'suggested_locations': file_ops_data.get('suggested_locations', []),
                'needs_file_operations': True
            }
            
        except (json.JSONDecodeError, ValueError) as e:
            logger.error(f"Failed to parse Stage 2 JSON: {e}")
            logger.debug(f"Stage 2 raw response: {second_response['content'][:500]}...")
            # Return first stage response with indication of file operations needed
            return {
                'success': True,
                'text': first_content,
                'code': extracted_code,
                'filename': suggested_filename,
                'file_operations': [],
                'needs_file_operations': True,
                'error': 'File operations formatting failed, but content is available'
            }
        
    except Exception as e:
        logger.error(f"Error in two-stage system: {e}")
        return {
            'success': False,
            'error': f'Two-stage system error: {str(e)}'
        }

def main():
    """
    Main function for command line usage
    """
    if len(sys.argv) < 2:
        print(json.dumps({
            'success': False,
            'error': 'Usage: python groq_api.py <prompt> [code] [active_file_path]'
        }))
        sys.exit(1)
    
    prompt = sys.argv[1]
    code = sys.argv[2] if len(sys.argv) > 2 else ""
    active_file_path = sys.argv[3] if len(sys.argv) > 3 else "untitled"
    
    result = call_groq_api(prompt, code, active_file_path)
    print(json.dumps(result, indent=2))

if __name__ == '__main__':
    main()
