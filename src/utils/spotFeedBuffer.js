// Holds the latest TREASURY_SPOT_RATES_FEED values outside React and Redux.
//
// Redux used to keep only ONE feed object, so when messages for different
// instruments arrived back to back, React rendered just the last one and the
// others never reached the table. Here every message is stored immediately,
// keyed per instrument, so a newer message only replaces an older one for the
// *same* instrument. Size is bounded by the number of instruments, and values
// keep being stored while the table is unmounted so a remount shows the latest.

const crosses = new Map(); // `${instrumentID}_${secondaryInstrumentID}` -> instrumentCrossRate
const spots = new Map(); // instrumentID -> instrumentParitySpot
const listeners = new Set();

export const pushSpotFeed = (feed) => {
  if (!feed) return;

  const cross = feed.instrumentCrossRate;
  const spot = feed.instrumentParitySpot;
  if (!cross && !spot) return;

  if (cross) {
    crosses.set(`${cross.instrumentID}_${cross.secondaryInstrumentID}`, cross);
  }
  if (spot) {
    // A spot update is stamped with the time of the cross that came in the same
    // message (as before), so keep that time with the spot.
    spots.set(
      spot.instrumentID,
      cross ? { ...spot, feedTime: cross.updateDateTime } : spot
    );
  }

  listeners.forEach((listener) => listener());
};

export const hasPendingSpotFeed = () => crosses.size > 0 || spots.size > 0;

// Returns everything buffered since the last drain and empties the buffer.
export const drainSpotFeed = () => {
  const drained = {
    crosses: [...crosses.values()],
    spots: [...spots.values()],
  };
  crosses.clear();
  spots.clear();
  return drained;
};

export const subscribeSpotFeed = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
