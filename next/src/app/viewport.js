// A software keyboard can cover part of the layout viewport without changing dvh.
// Leave pinch zoom to the browser and keep large screens on the normal CSS path.
const view = window.visualViewport, root = document.documentElement;
let frame, width = innerWidth;
function measure() {
  frame = 0;
  const compact = innerWidth < 1024 && view.scale === 1;
  root.style.setProperty('--view-h', compact ? view.height + 'px' : '');
  root.style.setProperty('--view-top', compact ? view.offsetTop + 'px' : '');
  const covered = compact && view.height < innerHeight - 1;
  root.toggleAttribute('data-covered', covered);
  const field = document.activeElement;
  if ((covered || (compact && width !== innerWidth)) && field?.matches('input,select,textarea,[contenteditable=true]')) {
    field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  width = innerWidth;
}
function schedule() { if (!frame) frame = requestAnimationFrame(measure); }
view.addEventListener('resize', schedule);
view.addEventListener('scroll', schedule);
window.addEventListener('resize', schedule);
measure();
