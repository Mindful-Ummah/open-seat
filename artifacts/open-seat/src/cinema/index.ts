/**
 * Open Seat cinema layer. Everything three.js lives in ./stage and is loaded
 * lazily (after first paint, when on screen, when WebGL works). Importing
 * from here costs only a few KB of React.
 *
 *   <DuskTableHero openSeats lit maghribFraction />      home hero, ambient
 *   <SeatLitMoment onDone seatCount litCount partySize /> seat confirmed, ≤ 2 s
 *   <GrowingTable seats litCount />                       virtual table, 0.4 s / seat
 *   <LightAcrossWorld from to litCount onDone />          globe, ≤ 4 s
 *
 * Canvases are aria-hidden; each scene renders a text equivalent.
 */
export { DuskTableHero, SeatLitMoment, GrowingTable, LightAcrossWorld, TableScene } from './scenes';
export type { DuskTableHeroProps, SeatLitMomentProps, GrowingTableProps, LightAcrossWorldProps } from './scenes';
export { SHOTS } from './shots';
export type { GeoPoint, ShotName, TableSceneProps } from './shots';
export { preloadCinema } from './support';
