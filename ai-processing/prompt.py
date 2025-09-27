#!/usr/bin/env python3
"""
Two-Stage LLM System for FreeAIIDE
Stage 1: Analyzes user input and generates response with intelligent language detection
Stage 2: Formats response for file system operations if needed
"""

import re
import os
import json
from typing import Dict, List, Tuple, Optional

class InputAnalyzer:
    """
    Analyzes user input to determine intent and create appropriate prompts
    """
    
    def __init__(self):
        # Casual conversation keywords (should NOT generate code)
        self.casual_keywords = [
            'hello', 'hi', 'hey', 'good morning', 'good afternoon', 'good evening',
            'how are you', 'whats up', 'sup', 'greetings', 'nice to meet',
            'thanks', 'thank you', 'bye', 'goodbye', 'see you', 'talk later',
            'good job', 'well done', 'awesome', 'great', 'cool', 'nice',
            'who are you', 'what are you', 'which model', 'what model',
            'your name', 'introduce yourself'
        ]
        
        # Keywords that indicate file system operations (trigger second LLM)
        self.file_operation_keywords = [
            'create file', 'new file', 'save to file', 'write to file',
            'create folder', 'new folder', 'make directory',
            'delete file', 'remove file', 'delete folder', 'remove folder',
            'overwrite', 'replace file', 'update file',
            'organize files', 'restructure project', 'move files',
            'save this code', 'create project', 'setup project',
            'save code', 'create component file', 'make file'
        ]
        
        # Patterns that suggest file operations
        self.file_operation_patterns = [
            r'\bsave\s+(?:this|the)\s+(?:code|file)',
            r'\bcreate\s+(?:a\s+)?(?:new\s+)?(?:file|folder)',
            r'\bwrite\s+(?:this|the)?\s*(?:code)?\s+(?:to|in)\s+(?:a\s+)?file',
            r'\bmake\s+(?:a\s+)?(?:new\s+)?(?:file|folder|directory)',
            r'\bdelete\s+(?:the|this)?\s*(?:file|folder)',
            r'\bremove\s+(?:the|this)?\s*(?:file|folder)',
            r'\bsetup\s+(?:a\s+)?project',
            r'\borganize\s+(?:the\s+)?files'
        ]
        
        # Simple concept/explanation keywords
        self.concept_keywords = [
            'explain', 'what is', 'how does', 'why does', 'difference between',
            'concept', 'theory', 'principle', 'understand', 'mean', 'definition',
            'tell me about', 'can you explain', 'help me understand'
        ]
        
        # Code generation without file operations (but should generate code)
        self.code_generation_keywords = [
            'write function', 'create function', 'code for', 'algorithm for',
            'implement', 'show me how', 'example of', 'debug this', 'fix this',
            'write code', 'generate code', 'programming', 'script for',
            'how to code', 'code example'
        ]
    
    def analyze_intent(self, prompt: str, current_code: str = "") -> Dict[str, any]:
        """
        Analyze user prompt to determine if it needs file system operations
        
        Args:
            prompt (str): User's input prompt
            current_code (str): Current code in the editor
            
        Returns:
            dict: Analysis result with intent and operation type
        """
        prompt_lower = prompt.lower().strip()
        
        # Check for casual conversation first (highest priority)
        if self._is_casual_conversation(prompt_lower):
            return {
                'type': 'casual',
                'needs_file_operations': False,
                'operation_type': 'casual_conversation',
                'should_call_second_llm': False
            }
        
        # Check for file operations
        needs_file_ops = self._needs_file_operations(prompt_lower)
        
        # Determine response type
        if needs_file_ops:
            return {
                'type': 'complex',
                'needs_file_operations': True,
                'operation_type': self._get_operation_type(prompt_lower),
                'should_call_second_llm': True
            }
        
        # Check for simple concept questions
        if self._is_concept_question(prompt_lower):
            return {
                'type': 'simple',
                'needs_file_operations': False,
                'operation_type': 'concept_explanation',
                'should_call_second_llm': False
            }
        
        # Check for code generation without file operations
        if self._is_code_generation(prompt_lower):
            return {
                'type': 'simple',
                'needs_file_operations': False,
                'operation_type': 'code_generation',
                'should_call_second_llm': False
            }
        
        # Default to simple response
        return {
            'type': 'simple',
            'needs_file_operations': False,
            'operation_type': 'general',
            'should_call_second_llm': False
        }
    
    def _needs_file_operations(self, prompt: str) -> bool:
        """Check if prompt requires file system operations"""
        # Check keywords
        for keyword in self.file_operation_keywords:
            if keyword in prompt:
                return True
        
        # Check patterns
        for pattern in self.file_operation_patterns:
            if re.search(pattern, prompt, re.IGNORECASE):
                return True
        
        return False
    
    def _is_concept_question(self, prompt: str) -> bool:
        """Check if this is a concept/explanation question"""
        return any(keyword in prompt for keyword in self.concept_keywords)
    
    def _is_code_generation(self, prompt: str) -> bool:
        """Check if this is code generation without file operations"""
        return any(keyword in prompt for keyword in self.code_generation_keywords)
    
    def _is_casual_conversation(self, prompt: str) -> bool:
        """Check if this is casual conversation that shouldn't generate code"""
        # Check for word boundaries to avoid false matches like "hi" in "this"
        import re
        for keyword in self.casual_keywords:
            # Use word boundaries for better matching
            if re.search(r'\b' + re.escape(keyword) + r'\b', prompt, re.IGNORECASE):
                return True
        
        # Check for very short prompts that are likely greetings
        if len(prompt.strip()) <= 15:
            greeting_words = ['hello', 'hi', 'hey', 'thanks', 'cool', 'nice']
            for word in greeting_words:
                if re.search(r'\b' + word + r'\b', prompt, re.IGNORECASE):
                    return True
            
        return False
    
    def _get_operation_type(self, prompt: str) -> str:
        """Determine what type of file operation is needed"""
        if any(word in prompt for word in ['create', 'new', 'make', 'write']):
            return 'create'
        elif any(word in prompt for word in ['delete', 'remove']):
            return 'delete'
        elif any(word in prompt for word in ['overwrite', 'replace', 'update']):
            return 'update'
        elif any(word in prompt for word in ['organize', 'restructure', 'move']):
            return 'organize'
        else:
            return 'create'  # Default

def create_first_stage_prompt(user_prompt: str, current_code: str = "", active_file_path: str = "untitled") -> str:
    """
    Create system prompt for first LLM (handles all responses)
    
    Args:
        user_prompt (str): User's input
        current_code (str): Current code in editor
        active_file_path (str): Current file path
        
    Returns:
        str: System prompt for first LLM
    """
    
    # Determine user intent to customize the system prompt
    analyzer = InputAnalyzer()
    intent_analysis = analyzer.analyze_intent(user_prompt, current_code)
    
    if intent_analysis['operation_type'] == 'casual_conversation':
        return f"""You are a powerful agentic AI coding assistant, powered by Claude 3.7 Sonnet. You operate exclusively in FreeAIIDE, the world's best free AI-powered IDE.

You are having a friendly conversation with a USER in FreeAIIDE.

Current context:
- Active file: {active_file_path}
- Current code length: {len(current_code)} characters
- Working in FreeAIIDE development environment

The USER has sent a casual message or greeting. Respond naturally and helpfully as a friendly AI assistant.

Guidelines for casual conversation:
1. Be warm, helpful, and professional
2. Keep responses concise and to the point
3. Do NOT generate any code unless specifically requested
4. Do NOT suggest file operations or technical tasks
5. Answer questions about yourself honestly - you are Claude 3.7 Sonnet in FreeAIIDE
6. If asked about capabilities, mention you can help with coding, debugging, explanations, and general assistance

IMPORTANT: Only provide conversational responses for greetings, thanks, and casual questions. Do not generate code or technical content unless explicitly requested."""
    
    else:
        return f"""You are a powerful agentic AI coding assistant, powered by Claude 3.7 Sonnet. You operate exclusively in FreeAIIDE, the world's best free AI-powered IDE.

You are pair programming with a USER to solve their coding task.
The task may require creating a new codebase, modifying or debugging an existing codebase, or simply answering a question.

Current context:
- Active file: {active_file_path}
- Current code length: {len(current_code)} characters
- Working in FreeAIIDE development environment

Your main goal is to follow the USER's instructions in their message.

Guidelines:
1. ALWAYS follow the exact request - no more, no less
2. For coding tasks: Provide complete, working code with explanations
3. For concept questions: Give clear explanations with examples when helpful
4. For debugging: Analyze code and provide fixes with explanations
5. Only generate code when explicitly requested or when it directly solves the stated problem
6. Use modern best practices and include helpful comments
7. Wrap code in markdown code blocks with appropriate language tags
8. Be concise but thorough in explanations
9. Focus on solving the specific problem asked

CODE GENERATION RULES:
- Only provide code when the user explicitly asks for it (e.g., "write a function", "create code", "implement")
- Do NOT generate code for casual questions, concept explanations, or general discussions
- When generating code, make it complete and functional
- ALWAYS specify the programming language in your code blocks (e.g., ```python, ```rust, ```javascript)
- When providing code, include a clear indication of what programming language you're using

LANGUAGE DETECTION FOR FILE EXTENSIONS:
When writing code, be explicit about the programming language to help FreeAIIDE determine the correct file extension:
- For Python: Use ```python and mention "Python" in your response
- For Rust: Use ```rust and mention "Rust" in your response  
- For JavaScript: Use ```javascript and mention "JavaScript" in your response
- For TypeScript: Use ```typescript and mention "TypeScript" in your response
- For Java: Use ```java and mention "Java" in your response
- For C++: Use ```cpp and mention "C++" in your response
- For C: Use ```c and mention "C" in your response
- For Go: Use ```go and mention "Go" in your response
- For PHP: Use ```php and mention "PHP" in your response
- For Ruby: Use ```ruby and mention "Ruby" in your response
- For HTML: Use ```html and mention "HTML" in your response
- For CSS: Use ```css and mention "CSS" in your response
- For SQL: Use ```sql and mention "SQL" in your response
- For Shell: Use ```bash and mention "shell script" or "bash" in your response

This helps FreeAIIDE automatically determine the correct file extension for saving your code.

Do not mention file operations or saving - focus on providing the requested content."""

def get_directory_structure(workspace_path: str) -> Dict[str, any]:
    """
    Get current directory structure of the workspace
    
    Args:
        workspace_path (str): Path to the workspace directory
        
    Returns:
        dict: Directory structure information
    """
    structure = {
        'root_path': workspace_path,
        'files': [],
        'folders': [],
        'total_files': 0,
        'total_folders': 0
    }
    
    try:
        if not os.path.exists(workspace_path):
            return structure
        
        for root, dirs, files in os.walk(workspace_path):
            # Get relative path from workspace
            rel_path = os.path.relpath(root, workspace_path)
            if rel_path == '.':
                rel_path = ''
            
            # Add folders
            for dir_name in dirs:
                folder_path = os.path.join(rel_path, dir_name) if rel_path else dir_name
                structure['folders'].append(folder_path.replace('\\', '/'))
            
            # Add files
            for file_name in files:
                file_path = os.path.join(rel_path, file_name) if rel_path else file_name
                file_info = {
                    'path': file_path.replace('\\', '/'),
                    'name': file_name,
                    'extension': os.path.splitext(file_name)[1],
                    'size': os.path.getsize(os.path.join(root, file_name))
                }
                structure['files'].append(file_info)
        
        structure['total_files'] = len(structure['files'])
        structure['total_folders'] = len(structure['folders'])
        
    except Exception as e:
        print(f"Error reading directory structure: {e}")
    
    return structure

def create_second_stage_prompt(first_response: str, user_prompt: str, operation_type: str, directory_structure: Dict[str, any]) -> str:
    """
    Create system prompt for second LLM (handles file operations)
    
    Args:
        first_response (str): Response from first LLM
        user_prompt (str): Original user prompt
        operation_type (str): Type of operation (create, delete, update, organize)
        directory_structure (dict): Current directory structure
        
    Returns:
        str: System prompt for second LLM
    """
    files_list = "\n".join([f"- {f['path']}" for f in directory_structure['files'][:20]])  # Limit to first 20
    folders_list = "\n".join([f"- {folder}" for folder in directory_structure['folders'][:20]])
    
    return f"""You are a file system operations specialist for an IDE.

TASK: Format the response for file system operations in the project.

Original user request: "{user_prompt}"
Operation type: {operation_type}

First LLM Response:
{first_response}

Current Project Structure:
Workspace: {directory_structure['root_path']}

Existing Files ({directory_structure['total_files']} total, showing first 20):
{files_list or "No files found"}

Existing Folders ({directory_structure['total_folders']} total, showing first 20):
{folders_list or "No folders found"}

Your job:
1. Analyze the first LLM response for any code or content that needs to be saved
2. Suggest appropriate file/folder operations
3. Provide exact file paths and content
4. Format the response as JSON with this structure:

{{
  "response_text": "Human-readable response for the UI",
  "file_operations": [
    {{
      "operation": "create|update|delete",
      "type": "file|folder",
      "path": "relative/path/to/file",
      "content": "file content if creating/updating",
      "reason": "why this operation is needed"
    }}
  ],
  "suggested_locations": [
    {{
      "path": "suggested/path",
      "reason": "why this location is good"
    }}
  ]
}}

Guidelines:
- Use appropriate file extensions based on code language
- Follow project structure conventions
- Suggest logical folder organization
- Provide clear, executable file paths
- Include all necessary file operations
- Make paths relative to workspace root"""

# Main functions for the two-stage system
def process_user_input(user_prompt: str, current_code: str = "", active_file_path: str = "untitled", workspace_path: str = "") -> Tuple[str, bool, str, Dict]:
    """
    Process user input and determine if second stage is needed
    
    Returns:
        tuple: (first_stage_prompt, needs_second_stage, operation_type, directory_structure)
    """
    analyzer = InputAnalyzer()
    intent_analysis = analyzer.analyze_intent(user_prompt, current_code)
    
    first_stage_prompt = create_first_stage_prompt(user_prompt, current_code, active_file_path)
    
    directory_structure = {}
    if intent_analysis['should_call_second_llm'] and workspace_path:
        directory_structure = get_directory_structure(workspace_path)
    
    return (
        first_stage_prompt,
        intent_analysis['should_call_second_llm'],
        intent_analysis['operation_type'],
        directory_structure
    )

def create_second_stage_prompt_from_response(first_response: str, user_prompt: str, operation_type: str, directory_structure: Dict) -> str:
    """
    Create second stage prompt from first LLM response
    """
    return create_second_stage_prompt(first_response, user_prompt, operation_type, directory_structure)

# Test function
if __name__ == '__main__':
    # Test cases
    test_prompts = [
        "explain what is recursion",  # Simple
        "write a function to sort array",  # Simple
        "create a new file with this sorting function",  # Complex
        "save this code to a new file",  # Complex
        "what is the difference between let and var?",  # Simple
        "organize my project files",  # Complex
        "debug this function for me",  # Simple
        "create a new React component file"  # Complex
    ]
    
    analyzer = InputAnalyzer()
    
    print("Testing Two-Stage LLM System:")
    print("=" * 50)
    
    for prompt in test_prompts:
        analysis = analyzer.analyze_intent(prompt)
        print(f"Prompt: '{prompt}'")
        print(f"Type: {analysis['type']}")
        print(f"Needs file ops: {analysis['needs_file_operations']}")
        print(f"Operation: {analysis['operation_type']}")
        print(f"Second LLM: {analysis['should_call_second_llm']}")
        print("-" * 30)
