import type { AgentKind, AgentStatusState, ShowCodeEvent } from '../../../shared/types/events';

export type ReasoningNodeKind =
  | 'prompt'
  | 'thinking'
  | 'inspect'
  | 'edit'
  | 'command'
  | 'result';

export interface ReasoningFileRef {
  filePath: string;
  fileName: string;
  line?: number;
  lineEnd?: number;
  linesAdded?: number;
  linesRemoved?: number;
  action: 'read' | 'edit' | 'create' | 'delete';
}

export interface ReasoningCommandRef {
  command: string;
  exitCode?: number;
  output?: string;
}

export interface ReasoningFlowNode {
  id: string;
  kind: ReasoningNodeKind;
  timestamp: number;
  agent: AgentKind;
  title: string;
  fullText?: string;
  files?: ReasoningFileRef[];
  commands?: ReasoningCommandRef[];
  isLive?: boolean;
}

export interface ReasoningTurnFlow {
  turnIndex: number;
  promptSummary: string;
  timestamp: number;
  agent: AgentKind;
  nodes: ReasoningFlowNode[];
  stats: {
    thoughts: number;
    reads: number;
    edits: number;
    commands: number;
  };
}

function getFileName(fp: string): string {
  return fp.split(/[/\\]/).pop() || fp;
}

/**
 * Transforms real ShowCode events (newest-first store array) into chronological
 * turn-by-turn reasoning pipelines. Zero hallucination: every node originates from
 * real agent telemetry (`turn:start`, `agent:status`, `file:*`, `terminal:*`).
 */
export function buildReasoningTurnFlows(
  eventsNewestFirst: ShowCodeEvent[],
  liveAgentStatus?: { status: AgentStatusState; message: string; agent: AgentKind } | null
): ReasoningTurnFlow[] {
  if (eventsNewestFirst.length === 0) return [];
  const chronological = [...eventsNewestFirst].reverse();
  const turns: ReasoningTurnFlow[] = [];

  const ensureTurn = (seed: ShowCodeEvent): ReasoningTurnFlow => {
    if (turns.length > 0) return turns[turns.length - 1]!;
    const fallback: ReasoningTurnFlow = {
      turnIndex: 1,
      promptSummary: 'Active session',
      timestamp: seed.timestamp,
      agent: seed.agent,
      nodes: [],
      stats: { thoughts: 0, reads: 0, edits: 0, commands: 0 },
    };
    turns.push(fallback);
    return fallback;
  };

  for (const evt of chronological) {
    if (evt.type === 'turn:start') {
      const turn: ReasoningTurnFlow = {
        turnIndex: turns.length + 1,
        promptSummary: evt.promptSummary || evt.fullText?.slice(0, 120) || 'Prompt turn',
        timestamp: evt.timestamp,
        agent: evt.agent,
        nodes: [
          {
            id: `${evt.id}_prompt`,
            kind: 'prompt',
            timestamp: evt.timestamp,
            agent: evt.agent,
            title: evt.promptSummary || 'Prompt',
            fullText: evt.fullText || evt.promptSummary,
          },
        ],
        stats: { thoughts: 0, reads: 0, edits: 0, commands: 0 },
      };
      turns.push(turn);
      continue;
    }

    const turn = ensureTurn(evt);
    const last = turn.nodes[turn.nodes.length - 1];

    if (evt.type === 'agent:status') {
      if (evt.status === 'thinking' || evt.status === 'searching' || evt.status === 'fixing') {
        const text = evt.fullText || evt.message || '';
        if (!text && last?.kind === 'thinking') continue;
        if (last?.kind === 'thinking' && last.agent === evt.agent) {
          if (text && (!last.fullText || text.length >= last.fullText.length)) {
            last.fullText = text;
            last.title = evt.message || text.split(/\r?\n/)[0]?.slice(0, 110) || last.title;
          }
          last.timestamp = evt.timestamp;
        } else {
          turn.nodes.push({
            id: `${evt.id}_think`,
            kind: 'thinking',
            timestamp: evt.timestamp,
            agent: evt.agent,
            title: evt.message || evt.status,
            fullText: text || undefined,
          });
          turn.stats.thoughts += 1;
        }
      } else if (evt.status === 'idle') {
        const text = (evt.fullText || evt.message || '').trim();
        if (text) {
          turn.nodes.push({
            id: `${evt.id}_res`,
            kind: 'result',
            timestamp: evt.timestamp,
            agent: evt.agent,
            title: text.split(/\r?\n/)[0]?.slice(0, 110) || 'Done',
            fullText: text,
          });
        }
      }
      continue;
    }

    if (evt.type === 'agent:search') {
      if (last?.kind === 'inspect') {
        last.title = evt.query ? `Search: ${evt.query}` : last.title;
        last.timestamp = evt.timestamp;
      } else {
        turn.nodes.push({
          id: `${evt.id}_srch`,
          kind: 'inspect',
          timestamp: evt.timestamp,
          agent: evt.agent,
          title: `Search: ${evt.query}`,
          files: [],
        });
      }
      turn.stats.reads += 1;
      continue;
    }

    if (evt.type === 'file:read' || (evt.type === 'file:open' && evt.mode === 'read')) {
      const ref: ReasoningFileRef = {
        filePath: evt.filePath,
        fileName: getFileName(evt.filePath),
        line: evt.type === 'file:read' ? evt.lineStart : evt.lineRange?.start,
        lineEnd: evt.type === 'file:read' ? evt.lineEnd : evt.lineRange?.end,
        action: 'read',
      };
      if (last?.kind === 'inspect' && last.files) {
        const idx = last.files.findIndex(
          (f) => f.filePath.toLowerCase() === ref.filePath.toLowerCase()
        );
        if (idx >= 0) {
          last.files[idx] = { ...last.files[idx]!, ...ref };
        } else {
          last.files.push(ref);
        }
        last.title = `${last.files.length} file${last.files.length === 1 ? '' : 's'}`;
        last.timestamp = evt.timestamp;
      } else {
        turn.nodes.push({
          id: `${evt.id}_read`,
          kind: 'inspect',
          timestamp: evt.timestamp,
          agent: evt.agent,
          title: ref.fileName,
          files: [ref],
        });
      }
      turn.stats.reads += 1;
      continue;
    }

    if (evt.type === 'file:edit:apply' || evt.type === 'file:create' || evt.type === 'file:delete') {
      const ref: ReasoningFileRef = {
        filePath: evt.filePath,
        fileName: getFileName(evt.filePath),
        linesAdded: evt.type === 'file:edit:apply' ? evt.linesAdded : undefined,
        linesRemoved: evt.type === 'file:edit:apply' ? evt.linesRemoved : undefined,
        action:
          evt.type === 'file:create'
            ? 'create'
            : evt.type === 'file:delete'
              ? 'delete'
              : 'edit',
      };
      if (last?.kind === 'edit' && last.files) {
        const idx = last.files.findIndex(
          (f) => f.filePath.toLowerCase() === ref.filePath.toLowerCase()
        );
        if (idx >= 0) {
          const prev = last.files[idx]!;
          last.files[idx] = {
            ...ref,
            linesAdded:
              ref.linesAdded !== undefined
                ? (prev.linesAdded ?? 0) + ref.linesAdded
                : prev.linesAdded,
            linesRemoved:
              ref.linesRemoved !== undefined
                ? (prev.linesRemoved ?? 0) + ref.linesRemoved
                : prev.linesRemoved,
          };
        } else {
          last.files.push(ref);
        }
        last.title = `${last.files.length} file${last.files.length === 1 ? '' : 's'}`;
        last.timestamp = evt.timestamp;
      } else {
        turn.nodes.push({
          id: `${evt.id}_edit`,
          kind: 'edit',
          timestamp: evt.timestamp,
          agent: evt.agent,
          title: ref.fileName,
          files: [ref],
        });
      }
      turn.stats.edits += 1;
      continue;
    }

    if (evt.type === 'terminal:run') {
      const cmdRef: ReasoningCommandRef = { command: evt.command };
      if (last?.kind === 'command' && last.commands && last.commands.length < 12) {
        last.commands.push(cmdRef);
        last.title = `${last.commands.length} commands`;
        last.timestamp = evt.timestamp;
      } else {
        turn.nodes.push({
          id: `${evt.id}_cmd`,
          kind: 'command',
          timestamp: evt.timestamp,
          agent: evt.agent,
          title: evt.command.slice(0, 80),
          commands: [cmdRef],
        });
      }
      turn.stats.commands += 1;
      continue;
    }

    if (evt.type === 'terminal:output' && last?.kind === 'command' && last.commands?.length) {
      const latestCmd = last.commands[last.commands.length - 1]!;
      if (evt.exitCode !== undefined) latestCmd.exitCode = evt.exitCode;
      if (evt.chunk) {
        const nextOut = `${latestCmd.output ?? ''}${evt.chunk}`.slice(-1200);
        latestCmd.output = nextOut;
      }
    }
  }

  // Mark the final node of the latest turn as live when the agent is actively working
  if (liveAgentStatus && liveAgentStatus.status !== 'idle' && turns.length > 0) {
    const latestTurn = turns[turns.length - 1]!;
    const tail = latestTurn.nodes[latestTurn.nodes.length - 1];
    if (tail) {
      tail.isLive = true;
    }
  }

  return turns;
}
