// 背景采样几何与曲面折射。自研 Web 近似，不依赖原生 Apple 材质 API。
// Canvas 与 WebGL 共用同一层着色；清透不等于在透明图片后再垫一层白色。
export function glassAppearance(clarity, dark) {
  var value = Number(clarity);
  if (!isFinite(value)) value = 0.5;
  value = Math.max(0, Math.min(1, value));
  return { clarity: value, tint: 0.04 + (1 - value) * 0.26, tintColor: dark ? 24 : 255 };
}

export function coverGeometry(imageWidth, imageHeight, width, height) {
  if (!(imageWidth > 0 && imageHeight > 0 && width > 0 && height > 0)) return null;
  var scale = Math.max(width / imageWidth, height / imageHeight);
  return { scale: scale, left: (width - imageWidth * scale) / 2, top: (height - imageHeight * scale) / 2 };
}

export function lensSourceRect(imageWidth, imageHeight, width, height, x, y, glassWidth, glassHeight) {
  var cover = coverGeometry(imageWidth, imageHeight, width, height);
  if (!cover) return null;
  var left = Math.max(0, (x - cover.left) / cover.scale);
  var top = Math.max(0, (y - cover.top) / cover.scale);
  var right = Math.min(imageWidth, (x + glassWidth - cover.left) / cover.scale);
  var bottom = Math.min(imageHeight, (y + glassHeight - cover.top) / cover.scale);
  if (right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function lensBufferSize(width, height, video) {
  var scale = Math.min(1, 960 / width, 160 / height);
  if (video) scale = Math.min(scale, 0.6, Math.sqrt(18000 / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

export function lensCoordinate(x, y, width, height, clarity, resolution) {
  var radius = Math.max(1, Math.min(height, width) / 2);
  var cx = Math.max(radius, Math.min(width - radius, x));
  var cy = height / 2;
  var dx = x - cx;
  var dy = y - cy;
  var edge = Math.min(1, Math.sqrt(dx * dx + dy * dy) / radius);
  var strength = Math.pow(edge, 5) * (2 + 7 * Math.max(0, Math.min(1, clarity))) * (resolution || 1) / radius;
  return { x: x - dx * strength, y: y - dy * strength };
}

export function splitLayers(value) {
  var depth = 0;
  var start = 0;
  var layers = [];
  for (var i = 0; i < value.length; i++) {
    if (value.charAt(i) === '(') depth++;
    else if (value.charAt(i) === ')') depth--;
    else if (value.charAt(i) === ',' && depth === 0) {
      layers.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (value.slice(start).trim()) layers.push(value.slice(start).trim());
  return layers;
}

// 只绘制项目内置 CSS 渐变，不解析外部 HTML 或复制页面截图。
export function paintGradient(context, value, width, height) {
  var layers = splitLayers(value || '');
  context.fillStyle = '#4a8ace';
  context.fillRect(0, 0, width, height);
  for (var i = layers.length - 1; i >= 0; i--) {
    var layer = layers[i];
    var stops = splitLayers(layer.slice(layer.indexOf('(') + 1, -1));
    if (stops.length < 2) continue;
    var radial = layer.indexOf('radial-gradient') === 0;
    var spec = stops.shift();
    context.save();
    var gradient;
    if (radial) {
      var match = /(\d+)%\s+(\d+)%\s+at\s+(\d+)%\s+(\d+)%/.exec(spec);
      var rx = width * (match ? Number(match[1]) / 100 : 0.8);
      var ry = height * (match ? Number(match[2]) / 100 : 0.8);
      context.translate(width * (match ? Number(match[3]) / 100 : 0.5), height * (match ? Number(match[4]) / 100 : 0.5));
      context.scale(rx, ry);
      gradient = context.createRadialGradient(0, 0, 0, 0, 0, 1);
    } else {
      var angle = (parseFloat(spec) || 135) * Math.PI / 180;
      var vx = Math.sin(angle);
      var vy = -Math.cos(angle);
      var length = Math.abs(width * vx) + Math.abs(height * vy);
      gradient = context.createLinearGradient(width / 2 - vx * length / 2, height / 2 - vy * length / 2, width / 2 + vx * length / 2, height / 2 + vy * length / 2);
    }
    for (var j = 0; j < stops.length; j++) {
      var color = /(rgba?\([^)]+\)|#[\da-f]{3,8})\s*([\d.]+)%/i.exec(stops[j]);
      if (color) gradient.addColorStop(Math.max(0, Math.min(1, Number(color[2]) / 100)), color[1]);
    }
    context.fillStyle = gradient;
    if (radial) {
      context.setTransform(1, 0, 0, 1, 0, 0);
    }
    context.fillRect(0, 0, width, height);
    context.restore();
  }
}
