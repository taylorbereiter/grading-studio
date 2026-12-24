// A video picked in Google Drive, kept as a link to it: the shortcut file the current app writes (src/video.js drvBytes), holding only
// the link, its name and its size. The video itself stays in Drive and plays from there (whole/stream.js), so a class's worth of
// videos comes in at once with nothing downloaded.
// Pad: papers are told apart by their names and how long each file is (gopen.js batchIdOf). Two links to different videos would be the
// same length, so two assignments whose videos are named alike would open as one, with one set of marks. The filler's length comes from
// the video's own id: always the same for one video, another for any other. All of it stays under the 4,000 bytes a link may be (gmedia.js drvRef).
const pad = id => { let n = 0; for (const c of String(id)) n = (n * 31 + c.charCodeAt(0)) % 2999; return '.'.repeat(n + 1); };
export const drvBytes = d => new TextEncoder().encode('[InternetShortcut]\r\nURL=https://drive.google.com/file/d/' + d.id + '/view\r\nGsDrive=' + d.id + '\r\nName=' + String(d.name || '').replace(/[\r\n]+/g, ' ').slice(0, 120) + '\r\nSize=' + (d.size || 0) + '\r\nPad=' + pad(d.id) + '\r\n');
const EXT = /\.(mp4|mov|m4v|webm|mkv|3gp|3gpp|avi|wmv|mpe?g|mts|m2ts|ogv|flv)$/i;
// d: { id, name, size, mime } as the chooser gives it. Drive has no kind for some videos sent up from a phone, so then the name says.
export const isVideo = d => /^video\//.test(d.mime || '') || ((!d.mime || d.mime === 'application/octet-stream') && EXT.test(d.name || ''));
// The link as a file, named as the video is. file.drv is the video picked, for the boxes that show its name and play it (mark/peek.jsx).
export function videoFile(d) {
  const f = new File([drvBytes(d)], (String(d.name || '').replace(EXT, '').replace(/[\\/]+/g, '-').trim() || 'Video') + '.url');
  f.drv = { id: d.id, name: d.name, size: d.size || 0 };
  return f;
}
