/** A bad shader draws nothing at all, so it has to say so. */
export const compileProgram = (
  context: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
): WebGLProgram => {
  const program = context.createProgram();
  for (const [type, source] of [
    [context.VERTEX_SHADER, vertex],
    [context.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = context.createShader(type)!;
    context.shaderSource(shader, source);
    context.compileShader(shader);
    context.attachShader(program, shader);
  }
  context.linkProgram(program);
  if (!context.getProgramParameter(program, context.LINK_STATUS)) {
    console.error("A map shader failed to compile", context.getProgramInfoLog(program));
  }

  return program;
};
