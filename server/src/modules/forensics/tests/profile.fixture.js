// TEST FIXTURE ONLY. Same values as Berra's sourceManifests.inspectionProfile
// (feat/berra-platform docs/database/SOURCE_MANIFEST.json). Production reads the stored manifest.
export const IGNOU_PROFILE = Object.freeze({
  id: 'four-point-ignou-v1',
  sourceUrl: 'https://www.egyankosh.ac.in/bitstream/123456789/100447/1/Unit-18.pdf#page=5',
  lengthBreakpointsMm: [76.2, 152.4, 228.6],
  lengthPoints: [1, 2, 3, 4],
  holeBreakpointMm: 25.4,
  holePoints: [2, 4],
  linearYardMm: 914.4,
  capPerLinearYard: 4,
  reportAreaYd2: 100,
  reviewThreshold: 40,
  context: 'Educational inspection profile based on IGNOU Unit 18 Table 18.1. Confirm calibration and buyer threshold before use.',
})
