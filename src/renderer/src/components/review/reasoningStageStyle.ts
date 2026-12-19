import {
  Brain,
  CheckCircle2,
  Eye,
  FileCode2,
  MessageSquare,
  Terminal,
} from 'lucide-react';
import type { ReasoningNodeKind } from '../../lib/reasoningFlow';

export interface ReasoningStageStyle {
  color: string;
  bg: string;
  border: string;
  Icon: typeof Brain;
}

/**
 * Shared visual tokens for every Reasoning Flow stage so the full Reasoning Flow GUI
 * and the Orbital Mother Robot current-step pill always use identical icons and colors.
 */
export const REASONING_STAGE_STYLE: Record<ReasoningNodeKind, ReasoningStageStyle> = {
  prompt: {
    color: 'var(--accent)',
    bg: 'rgba(59, 130, 246, 0.12)',
    border: 'rgba(59, 130, 246, 0.35)',
    Icon: MessageSquare,
  },
  thinking: {
    color: '#a855f7',
    bg: 'rgba(168, 85, 247, 0.13)',
    border: 'rgba(168, 85, 247, 0.38)',
    Icon: Brain,
  },
  inspect: {
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.12)',
    border: 'rgba(56, 189, 248, 0.35)',
    Icon: Eye,
  },
  edit: {
    color: 'var(--edit-add)',
    bg: 'rgba(16, 185, 129, 0.12)',
    border: 'rgba(16, 185, 129, 0.35)',
    Icon: FileCode2,
  },
  command: {
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.35)',
    Icon: Terminal,
  },
  result: {
    color: '#14b8a6',
    bg: 'rgba(20, 184, 166, 0.12)',
    border: 'rgba(20, 184, 166, 0.35)',
    Icon: CheckCircle2,
  },
};
