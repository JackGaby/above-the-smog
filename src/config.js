// Every number the method uses lives here.
// STARTING ASSUMPTIONS, NOT VALIDATED IN BRAȘOV. Change by hand only, and bump `method` when you do.
import sensors from './sensors.json' with { type: 'json' };

export const config = {
  method: '1.1.0',

  zones: [ // metres; `to` is exclusive
    { id: 'city', from: 0, to: 640 },
    { id: 'lower_tampa', from: 640, to: 800 },
    { id: 'upper_tampa', from: 800, to: 960 },
    // 960-1000 m belongs to no zone; the app says "between zones".
    { id: 'poiana', from: 1000, to: 1100 },
    { id: 'postavaru', from: 1100, to: 1800 },
  ],

  city: { lat: 45.655, lon: 25.605, radiusKm: 8, maxGroundM: 650, elevationM: 560 },

  pm: {
    elevated: 15,         // µg/m³. Borrowed from the WHO 24-hour guideline; NOT a legal hourly limit.
    cleanUpperQuartile: 20, // "clean" also needs the upper quartile below this
    min: 0, max: 1000,    // outside this is impossible
    minGroups: 5,         // independent sensor groups needed
    groupKm: 0.5,         // sensors closer than this count as one group
    outlierAbs: 40, outlierMads: 6, // reject if further from the median than BOTH allow
    stuckRuns: 8,         // identical value this many updates in a row = stuck
    fogHumidity: 90,      // % above which low-cost PM readings are flagged
    indoorTempExcess: 8,  // °C warmer than the typical neighbour sensor = probably indoors or on a warm wall
  },

  maxReadingAgeMin: 120,

  stations: { // elevations are those reported by the official feed
    ghimbav: { wigos: '0-20000-0-15300', name: 'Brașov (Ghimbav)', elevationM: 535.5 },
    predeal: { wigos: '0-20000-0-15302', name: 'Predeal', elevationM: 1091 },
    fundata: { wigos: '0-20000-0-15301', name: 'Fundata', elevationM: 1386 },
    sinaia: { wigos: '0-20000-0-15325', name: 'Sinaia 1500', elevationM: 1511 },
    omu: { wigos: '0-20000-0-15280', name: 'Vârful Omu', elevationM: 2507 }, // shown only; too high for the calculation
  },
  trapping: {
    pairs: ['predeal', 'fundata', 'sinaia'],
    minPairs: 2,
    mixing: 0.55,        // °C cooling per 100 m at or above this: probably mixing
    inversion: 0,        // below this it gets warmer with height
    maxSpread: 0.4,      // larger difference between stations lowers confidence
    windyMs: 5,          // valley wind at or above this contradicts trapping
  },

  layer: { // broad range for the possible layer top, from the model's boundary-layer height
    lowFactor: 0.5, highFactor: 1.6, extraM: 100, minThicknessM: 100,
    deepM: 900,          // a model layer this deep contradicts observed trapping
  },
  forecast: { maxRunAgeH: 18, maxStepGapH: 2, hours: 24 },

  reports: { maxAgeMin: 180, perHourPerPerson: 6, perHourTotal: 60 },
  estimateMaxAgeMin: 180,
  allowHigh: false,      // stays false until validation supports it
  alertAfterMin: 180,

  // Real measurement at about Postăvaru's height, but ~25 km away. It can only make the answer MORE careful:
  // polluted air up there (at or above pm.elevated) cancels "cleaner" for Poiana and Postăvaru.
  // Outdoor unit in Fundata. Its published position is shifted; its air pressure matches ~1,390 m.
  mountainPm: { id: 'A00069BE', name: 'Fundata', elevationM: 1390 },
  sensors,
};
