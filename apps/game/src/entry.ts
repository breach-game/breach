import { arrive } from './passage.ts';

// The settings and the saves are read as soon as the game loads: what a player brings comes first.
await arrive();
await import('./main.tsx');
