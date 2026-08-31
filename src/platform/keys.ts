/** LG Magic Remote / standard remote key codes. */
export const RemoteKey = {
  Left: 37,
  Up: 38,
  Right: 39,
  Down: 40,
  Enter: 13,
  Back: 461,
  Escape: 27,

  Red: 403,
  Green: 404,
  Yellow: 405,
  Blue: 406,

  Play: 415,
  Pause: 19,
  PlayPause: 179,
  Stop: 413,
  FastForward: 417,
  Rewind: 412,

  ChannelUp: 33,
  ChannelDown: 34,

  Info: 457,
} as const;

export type RemoteKeyName = keyof typeof RemoteKey;

const BY_CODE = new Map<number, RemoteKeyName>(
  Object.entries(RemoteKey).map(([name, code]) => [code, name as RemoteKeyName]),
);

export function keyName(event: KeyboardEvent): RemoteKeyName | undefined {
  const byCode = BY_CODE.get(event.keyCode);
  if (byCode) return byCode;
  // Desktop-browser fallbacks so the app is usable during development.
  switch (event.key) {
    case 'Backspace':
      return 'Back';
    case ' ':
      return 'PlayPause';
    default:
      return undefined;
  }
}
