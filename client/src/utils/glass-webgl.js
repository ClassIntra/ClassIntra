// WebGL 1 视频玻璃：直接在片元着色器中折射，不把每帧视频读回主线程。
// 控件图标/文字始终为普通 DOM，此处仅绘制背景。
import { glassAppearance } from './liquid-glass';
var VERTEX = 'attribute vec2 position; varying vec2 uv; void main(){ uv=vec2((position.x+1.0)*0.5,(1.0-position.y)*0.5); gl_Position=vec4(position,0.0,1.0); }';
var FRAGMENT = [
  'precision mediump float;',
  'varying vec2 uv;',
  'uniform sampler2D source;',
  'uniform vec4 crop;',
  'uniform vec2 box;',
  'uniform float clarity;',
  'uniform float tint;',
  'uniform float dark;',
  'void main(){',
  '  float r=max(1.0,min(box.x,box.y)*0.5);',
  '  vec2 p=uv*box;',
  '  vec2 center=vec2(clamp(p.x,r,box.x-r),box.y*0.5);',
  '  vec2 d=p-center;',
  '  float edge=min(1.0,length(d)/r);',
  '  float strength=pow(edge,5.0)*(2.0+7.0*clarity)/r;',
  '  vec2 bent=clamp((p-d*strength)/box,0.0,1.0);',
  '  vec3 color=texture2D(source,crop.xy+bent*crop.zw).rgb;',
  '  gl_FragColor=vec4(mix(color,vec3(mix(255.0,24.0,dark)/255.0),tint),1.0);',
  '}'
].join('\n');

export function createGlassRenderer(canvas) {
  var gl;
  var shaders = [];
  var program;
  var texture;
  var buffer;
  var disposed = false;
  function dispose() {
    if (!gl || disposed) return;
    disposed = true;
    if (texture) gl.deleteTexture(texture);
    if (buffer) gl.deleteBuffer(buffer);
    if (program) gl.deleteProgram(program);
    shaders.forEach(function(shader) { gl.deleteShader(shader); });
  }
  try {
    gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    var textureLimit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    var uploadedImage;
    var uploadedWidth = 0;
    var uploadedHeight = 0;
    function compile(type, source) {
      var shader = gl.createShader(type);
      if (!shader) throw new Error('Shader unavailable');
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('Shader compilation failed');
      return shader;
    }
    program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Shader linking failed');
    gl.useProgram(program);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
    var position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.uniform1i(gl.getUniformLocation(program, 'source'), 0);
    var locations = {};
    ['crop', 'box', 'clarity', 'tint', 'dark'].forEach(function(key) { locations[key] = gl.getUniformLocation(program, key); });
    return {
      dispose: dispose,
      draw: function(image, rect, width, height, clarity, dark) {
        if (disposed || gl.isContextLost() || !image || !image.videoWidth || !image.videoHeight || !rect) return false;
        if (image.videoWidth > textureLimit || image.videoHeight > textureLimit) return false;
        var validateUpload = uploadedImage !== image || uploadedWidth !== image.videoWidth || uploadedHeight !== image.videoHeight;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(program);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        if (validateUpload && gl.getError() !== gl.NO_ERROR) return false;
        uploadedImage = image;
        uploadedWidth = image.videoWidth;
        uploadedHeight = image.videoHeight;
        gl.uniform4f(locations.crop, rect.x / image.videoWidth, rect.y / image.videoHeight, rect.width / image.videoWidth, rect.height / image.videoHeight);
        gl.uniform2f(locations.box, width, height);
        var appearance = glassAppearance(clarity, dark);
        gl.uniform1f(locations.clarity, appearance.clarity);
        gl.uniform1f(locations.tint, appearance.tint);
        gl.uniform1f(locations.dark, dark ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        return true;
      }
    };
  } catch (e) { dispose(); return null; }
}
