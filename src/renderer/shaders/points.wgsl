struct Uniforms {
  mvp: mat4x4<f32>,
  pointSizePx: f32,
  viewportWidth: f32,
  viewportHeight: f32,
  originZ: f32,
  fade: f32,
  shareAtUnitDepth: f32,
  shareCoveredByAncestors: f32,
};
@group(0) @binding(0) var<uniform> u: Uniforms;

struct ColorSettings {
  mode: f32,
  elevationMin: f32,
  elevationMax: f32,
  intensityMin: f32,
  intensityMax: f32,
  _pad0: f32,
  _pad1: f32,
  _pad2: f32,
  hiddenClasses: array<vec4<u32>, 2>,
};
@group(0) @binding(1) var<uniform> cs: ColorSettings;

@group(0) @binding(2) var<storage, read> pointWords: array<u32>;

const WORDS_PER_POINT = 5u;
const CORNERS_PER_POINT = 4u;
const RANK_LEVELS = 256.0;

struct Point {
  position: vec3<f32>,
  color: vec4<f32>,
  packed: u32,
};

fn readPoint(index: u32) -> Point {
  let first = index * WORDS_PER_POINT;
  return Point(
    vec3<f32>(
      bitcast<f32>(pointWords[first]),
      bitcast<f32>(pointWords[first + 1u]),
      bitcast<f32>(pointWords[first + 2u]),
    ),
    unpack4x8unorm(pointWords[first + 3u]),
    pointWords[first + 4u],
  );
}

fn cornerOf(vertexIndex: u32) -> vec2<f32> {
  let corner = vertexIndex % CORNERS_PER_POINT;
  return vec2<f32>(f32(corner & 1u), f32(corner >> 1u)) * 2.0 - 1.0;
}

struct VertexOut {
  @builtin(position) clipPosition: vec4<f32>,
  @location(0) color: vec4<f32>,
  @location(1) uv: vec2<f32>,
  @location(2) @interpolate(flat) fade: f32,
};

fn colorForPoint(in: Point) -> vec4<f32> {
  let mode = i32(round(cs.mode));
  let intensityRaw = in.packed & 0xffffu;
  let classificationRaw = (in.packed >> 16u) & 0xffu;

  if (mode == 1) {
    let worldZ = u.originZ + in.position.z;
    let range = cs.elevationMax - cs.elevationMin;
    var t = 0.0;
    if (range > 0.0) {
      t = clamp((worldZ - cs.elevationMin) / range, 0.0, 1.0);
    }
    return vec4<f32>(elevationOrIntensityRampColor(t), in.color.a);
  }
  if (mode == 2) {
    let range = cs.intensityMax - cs.intensityMin;
    var t = 0.0;
    if (range > 0.0) {
      t = clamp((f32(intensityRaw) - cs.intensityMin) / range, 0.0, 1.0);
    }
    return vec4<f32>(elevationOrIntensityRampColor(t), in.color.a);
  }
  if (mode == 3) {
    return vec4<f32>(classificationColor(classificationRaw), in.color.a);
  }
  return in.color;
}

fn isShownAtDepth(point: Point, depth: f32) -> bool {
  let share = u.shareAtUnitDepth / (depth * depth) - u.shareCoveredByAncestors;
  let rank = point.packed >> 24u;
  return f32(rank + 1u) <= share * RANK_LEVELS;
}

fn isOfHiddenClass(point: Point) -> bool {
  let code = (point.packed >> 16u) & 0xffu;
  let word = cs.hiddenClasses[code / 128u][(code / 32u) % 4u];
  return ((word >> (code % 32u)) & 1u) == 1u;
}

@vertex
fn vs_main(@builtin(vertex_index) vertexIndex: u32) -> VertexOut {
  let point = readPoint(vertexIndex / CORNERS_PER_POINT);
  let corner = cornerOf(vertexIndex);

  let clip = u.mvp * vec4<f32>(point.position, 1.0);

  let ndcHalf = vec2<f32>(u.pointSizePx / u.viewportWidth, u.pointSizePx / u.viewportHeight);

  var out: VertexOut;
  if (!isShownAtDepth(point, clip.w) || isOfHiddenClass(point)) {
    out.clipPosition = vec4<f32>(0.0, 0.0, -1.0, 1.0);
    return out;
  }
  out.clipPosition = vec4<f32>(clip.xy + corner * ndcHalf * clip.w, clip.z, clip.w);
  out.color = colorForPoint(point);
  out.uv = corner;
  out.fade = u.fade;
  return out;
}

@fragment
fn fs_main_round(in: VertexOut) -> @location(0) vec4<f32> {
  if (dot(in.uv, in.uv) > 1.0) {
    discard;
  }
  return in.color;
}

@fragment
fn fs_main_square(in: VertexOut) -> @location(0) vec4<f32> {
  return in.color;
}

fn bayer4(p: vec2<u32>) -> f32 {
  var m = array<f32, 16>(
     0.0,  8.0,  2.0, 10.0,
    12.0,  4.0, 14.0,  6.0,
     3.0, 11.0,  1.0,  9.0,
    15.0,  7.0, 13.0,  5.0,
  );
  let i = (p.y & 3u) * 4u + (p.x & 3u);
  return (m[i] + 0.5) / 16.0;
}

@fragment
fn fs_main_round_fade(in: VertexOut) -> @location(0) vec4<f32> {
  if (dot(in.uv, in.uv) > 1.0) {
    discard;
  }
  if (in.fade <= bayer4(vec2<u32>(in.clipPosition.xy))) {
    discard;
  }
  return in.color;
}

@fragment
fn fs_main_square_fade(in: VertexOut) -> @location(0) vec4<f32> {
  if (in.fade <= bayer4(vec2<u32>(in.clipPosition.xy))) {
    discard;
  }
  return in.color;
}
