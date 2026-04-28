import sharp from 'sharp';
import { writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const iconsDir = join(__dirname, '..', 'src-tauri', 'icons');

// Create a simple colored square as PNG first
const size = 256;
const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
  <rect width="${size}" height="${size}" fill="#863bff"/>
</svg>
`;

// Generate PNG from SVG
const pngBuffer = await sharp(Buffer.from(svg))
  .png()
  .toBuffer();

// Create ICO file (multi-resolution icon)
// ICO header: 6 bytes (reserved, type, count)
// ICONDIRENTRY: 16 bytes each
// Image data follows

const sizes = [256, 128, 64, 32, 16];
let offset = 6 + (sizes.length * 16); // header + directory entries
const entries = [];
const imageData = [];

for (const size of sizes) {
  const resized = await sharp(pngBuffer)
    .resize(size, size)
    .png()
    .toBuffer();
  
  // ICONDIRENTRY structure
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size === 256 ? 0 : size, 0); // width (0 means 256)
  entry.writeUInt8(size === 256 ? 0 : size, 1); // height
  entry.writeUInt8(0, 2); // color palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(resized.length, 8); // image size
  entry.writeUInt32LE(offset, 12); // offset to image data
  
  entries.push(entry);
  imageData.push(resized);
  offset += resized.length;
}

// ICO header
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type (1 = icon)
header.writeUInt16LE(sizes.length, 4); // count

// Combine all parts
const icoBuffer = Buffer.concat([header, ...entries, ...imageData]);

writeFileSync(join(iconsDir, 'icon.ico'), icoBuffer);
console.log('Created icon.ico');
