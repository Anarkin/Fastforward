import { inheritedEnv, withEnvOverrides } from '../../../lib/main/gitCommand';

export function userCodeEnv(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  return withEnvOverrides(
    inheritedEnv(sourceEnv, platform),
    { GIT_TERMINAL_PROMPT: '0', GIT_ADVICE: '0' },
    platform,
  );
}

export function gitProcessOptions(platform = process.platform): {
  readonly windowsHide: true;
  readonly detached: boolean;
} {
  return { windowsHide: true, detached: platform !== 'win32' };
}
