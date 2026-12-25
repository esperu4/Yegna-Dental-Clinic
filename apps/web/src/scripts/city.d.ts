export function startCity(
  canvas: HTMLCanvasElement,
  options: {
    /** The monument, the university wall, the school, the bank compound. */
    names: readonly string[];
    /** Whether the windows are lit. */
    night: () => boolean;
    still: () => boolean;
  },
): { redraw(): void };
