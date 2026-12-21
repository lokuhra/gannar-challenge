/**
 * Policy floor of the live odds (D182): a live side under it is near-certain and is not offered.
 * `live-min-odds.sql` publishes this value, the demo flags selections under it as closed and the
 * hourly reset keeps an active floor up to it, never a higher one.
 */
export const LIVE_ODDS_POLICY_FLOOR = '1.05';
