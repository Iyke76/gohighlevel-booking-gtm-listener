/* Wraps the ES5 source in a <script> tag for GTM Custom HTML.
 * Usage: node build/wrap-deploy.js
 * Output: dist/ghl-booking-listener-v<version>.gtm.html
 */
'use strict';
var fs = require('fs');
var path = require('path');

var root = path.join(__dirname, '..');
var pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
var src = fs.readFileSync(path.join(root, 'src', 'ghl-booking-listener.src.js'), 'utf8');

var headerVersion = /GHL Booking Listener v([\d.]+)/.exec(src);
var runtimeVersion = /_ec_ghl_booking_version = '([\d.]+)'/.exec(src);
if (!headerVersion || !runtimeVersion || headerVersion[1] !== pkg.version || runtimeVersion[1] !== pkg.version) {
  console.error('Version mismatch: package.json ' + pkg.version +
    ', header ' + (headerVersion && headerVersion[1]) +
    ', runtime ' + (runtimeVersion && runtimeVersion[1]));
  process.exit(1);
}

var forbidden = [
  [/\b(const|let)\s/, 'const/let'],
  [/=>/, 'arrow function'],
  [/`/, 'template literal']
];
forbidden.forEach(function (f) {
  if (f[0].test(src)) {
    console.error('ES5 check failed: ' + f[1] + ' found in source');
    process.exit(1);
  }
});

var out = '<script>\n' + src.replace(/\s+$/, '') + '\n</script>\n';
var dist = path.join(root, 'dist');
if (!fs.existsSync(dist)) fs.mkdirSync(dist);
var file = path.join(dist, 'ghl-booking-listener-v' + pkg.version + '.gtm.html');
fs.writeFileSync(file, out);
console.log('Wrote ' + path.relative(root, file) + ' (' + Buffer.byteLength(out) + ' bytes)');
