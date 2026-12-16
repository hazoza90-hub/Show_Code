export type SessionAgentKind =
  | 'antigravity'
  | 'claude-code'
  | 'codex'
  | 'opencode'
  | 'hermes'
  | 'zadloop'
  | 'zcode'
  | 'vscode'
  | 'universal-fs';

export type AgentKind = SessionAgentKind | 'generic' | 'demo';

export type AgentStatusState =
  | 'idle'
  | 'thinking'
  | 'reading'
  | 'searching'
  | 'editing'
  | 'running'
  | 'fixing';

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  status?: 'idle' | 'active' | 'created' | 'modified' | 'deleted';
  children?: FileTreeNode[];
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
}

export interface BaseEvent {
  id: string;
  timestamp: number;
  agent: AgentKind;
  workspacePath?: string;
  hydrated?: boolean;
}

export type ShowCodeEventPayload =
  | {
      type: 'file:open';
      filePath: string;
      content: string;
      language: string;
      mode: 'read' | 'edit';
      lineRange?: { start: number; end: number };
    }
  | {
      type: 'file:read';
      filePath: string;
      content?: string;
      lineStart: number;
      lineEnd: number;
    }
  | {
      type: 'file:edit:start';
      filePath: string;
      lineStart: number;
      lineEnd: number;
      summary?: string;
    }
  | {
      type: 'file:edit:apply';
      filePath: string;
      oldContent: string;
      newContent: string;
      linesAdded: number;
      linesRemoved: number;
      hunks?: DiffHunk[];
      lineStart?: number;
      lineEnd?: number;
    }
  | {
      type: 'file:cursor';
      filePath: string;
      line: number;
      endLine?: number;
      column?: number;
    }
  | {
      type: 'file:create';
      filePath: string;
      content: string;
      language: string;
    }
  | {
      type: 'file:delete';
      filePath: string;
    }
  | {
      type: 'file:close';
      filePath: string;
    }
  | {
      type: 'terminal:run';
      command: string;
      cwd?: string;
      sessionId: string;
    }
  | {
      type: 'terminal:output';
      sessionId: string;
      chunk: string;
      stream: 'stdout' | 'stderr';
      exitCode?: number;
    }
  | {
      type: 'agent:status';
      status: AgentStatusState;
      message: string;
      fullText?: string;
      thinking?: string;
      model?: string;
    }
  | {
      type: 'agent:search';
      query: string;
      matchesCount?: number;
    }
  | {
      type: 'turn:start';
      promptSummary?: string;
      fullText?: string;
    }
  | {
      type: 'workspace:detected';
      workspacePath: string;
      agent: AgentKind;
      files?: FileTreeNode[];
    }
  | {
      type: 'workspace:external-read';
      externalWorkspacePath: string;
      externalWorkspaceName: string;
      filePath: string;
      lineStart?: number;
      lineEnd?: number;
    }
  | {
      type: 'workspace:activity-prompt';
      targetWorkspacePath: string;
      targetWorkspaceName: string;
      targetAgent: AgentKind;
      summary?: string;
    };

export type ShowCodeEvent = BaseEvent & ShowCodeEventPayload;

export type ShowCodeEventInput = ShowCodeEventPayload & {
  agent: AgentKind;
  workspacePath?: string;
  timestamp?: number;
  hydrated?: boolean;
};
