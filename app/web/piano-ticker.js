// Wake the scheduler independently of artwork frames. Audio is scheduled against
// the AudioContext clock; this worker only requests the next short look-ahead.
let timer = null;
self.onmessage = ({data}) => {
  clearInterval(timer); timer = null;
  if (typeof data === 'number') timer = setTimeout(() => self.postMessage('tick'), data);
  else if (data === 'start') timer = setInterval(() => self.postMessage('tick'), 25);
};
