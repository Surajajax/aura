export const COLOR_SHADER = /* wgsl */ `
struct Parameters {
  brightness: f32,
  contrast: f32,
  saturation: f32,
  padding: f32,
}

@group(0) @binding(0)
var videoTexture: texture_external;

@group(0) @binding(1)
var videoSampler: sampler;

@group(0) @binding(2)
var<uniform> params: Parameters;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vertexMain(
  @builtin(vertex_index) index: u32
) -> VertexOutput {

  var positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0)
  );

  let p = positions[index];

  var output: VertexOutput;

  output.position = vec4f(p, 0.0, 1.0);

  output.uv =
    p * vec2f(0.5, -0.5) + vec2f(0.5);

  return output;
}

@fragment
fn fragmentMain(
  input: VertexOutput
) -> @location(0) vec4f {

  var color = textureSampleBaseClampToEdge(
    videoTexture,
    videoSampler,
    input.uv
  ).rgb;

  let luminance = dot(
    color,
    vec3f(0.2126, 0.7152, 0.0722)
  );

  color = mix(
    vec3f(luminance),
    color,
    params.saturation
  );

  color =
    (color - vec3f(0.5)) *
    params.contrast +
    vec3f(0.5);

  color += vec3f(params.brightness);

  return vec4f(
    clamp(color, vec3f(0.0), vec3f(1.0)),
    1.0
  );
}
`;