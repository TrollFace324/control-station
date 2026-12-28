// Expo Camera 58 exposes no iOS fit option. Change only the preview layer;
// the capture session, lens, resolution and permission flow stay untouched.
const fs = require('node:fs');
const path = require('node:path');
const dir = path.dirname(require.resolve('expo-camera/package.json'));
const file = path.join(dir, 'ios', 'Current', 'CameraView.swift');
const source = fs.readFileSync(file, 'utf8');
const fill = 'previewLayer.videoGravity = .resizeAspectFill';
const fit = 'previewLayer.videoGravity = .resizeAspect';

if (source.includes(fill)) {
  fs.writeFileSync(file, source.replace(fill, fit));
} else if (!source.split(/\r?\n/).some(line => line.trim() === fit)) {
  throw new Error('Проверьте настройку пропорций окна камеры для установленной версии expo-camera.');
}
