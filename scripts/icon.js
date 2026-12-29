// Multi-resolution 32-bit Windows icon, using the same two polygons as the sidebar.
const fs = require("node:fs");
const mark = [
  [
    [1, 32],
    [12, 4],
    [20, 4],
    [30, 21],
    [36, 4],
    [42, 4],
    [32, 32],
    [25, 32],
    [14, 14],
    [8, 32],
  ],
  [
    [11, 32],
    [16, 19],
    [20, 26],
    [18, 32],
  ],
];
function contains(p, x, y) {
  let inside = false;
  for (let i = 0; i < p.length; i++) {
    const [a, b] = p[i],
      [c, d] = p[(i + 1) % p.length];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a)
      inside = !inside;
  }
  return inside;
}
function bitmap(n) {
  const data = Buffer.alloc(40 + n * n * 4 + n * 4 * Math.ceil(n / 32));
  data.writeUInt32LE(40);
  data.writeUInt32LE(n, 4);
  data.writeUInt32LE(n * 2, 8);
  data.writeUInt16LE(1, 12);
  data.writeUInt16LE(32, 14);
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++) {
      const rgb = [0, 0, 0];
      let count = 0;
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 4; i++) {
          const x = (col + (i + 0.5) / 4) / n,
            y = (row + (j + 0.5) / 4) / n;
          if (
            Math.hypot(
              Math.max(0, Math.abs(x - 0.5) - 0.28),
              Math.max(0, Math.abs(y - 0.5) - 0.28),
            ) > 0.22
          )
            continue;
          const ink = mark.some((p) =>
            contains(p, (x - 0.5) * 53 + 21, (y - 0.5) * 53 + 18),
          );
          const pixel = ink
            ? [255, 255 - x * 92, 255 - x * 29]
            : [23 + x * 22, 19, 29 + x * 17];
          count++;
          for (let c = 0; c < 3; c++) rgb[c] += pixel[c];
        }
      const offset = 40 + ((n - 1 - row) * n + col) * 4;
      if (count)
        for (let c = 0; c < 3; c++)
          data[offset + c] = Math.round(rgb[2 - c] / count);
      data[offset + 3] = Math.round((count * 255) / 16);
    }
  return data;
}
const sizes = [16, 32, 48, 64, 128, 256];
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let pos = header.length;
const blocks = sizes.map((n, i) => {
  const bytes = bitmap(n);
  const off = 6 + i * 16;
  header[off] = header[off + 1] = n % 256;
  header.writeUInt16LE(1, off + 4);
  header.writeUInt16LE(32, off + 6);
  header.writeUInt32LE(bytes.length, off + 8);
  header.writeUInt32LE(pos, off + 12);
  pos += bytes.length;
  return bytes;
});
fs.writeFileSync("ui/assets/nova.ico", Buffer.concat([header, ...blocks]));
