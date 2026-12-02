import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const meritSql = await readFile(
  new URL("../supabase/migrations/20261202125500_add_verified_scoring_merit.sql", import.meta.url),
  "utf8",
);
const formatSql = await readFile(
  new URL("../supabase/migrations/20261202124600_limit_scoring_to_two_sets.sql", import.meta.url),
  "utf8",
);
const publicEndpoint = await readFile(
  new URL("../supabase/functions/public-camp-attendance/index.ts", import.meta.url),
  "utf8",
);

function expectedMerit(distance, score) {
  if (distance === 70) {
    if (score >= 640) return 15;
    if (score >= 630) return 12;
    if (score >= 620) return 10;
    if (score >= 611) return 8;
    if (score >= 600) return 5;
    return 0;
  }
  if (distance === 50) {
    if (score >= 630) return 3;
    if (score >= 616) return 2;
    if (score >= 600) return 1;
    return 0;
  }
  if (distance === 30) {
    if (score >= 660) return 3;
    if (score >= 640) return 2;
    if (score >= 620) return 1;
    return 0;
  }
  return 0;
}

test("70m merit thresholds and boundary values", () => {
  const cases = [[599, 0], [600, 5], [610, 5], [611, 8], [619, 8], [620, 10], [629, 10], [630, 12], [639, 12], [640, 15], [720, 15]];
  for (const [score, points] of cases) assert.equal(expectedMerit(70, score), points, `70m score ${score}`);
});

test("50m merit thresholds and boundary values", () => {
  const cases = [[599, 0], [600, 1], [615, 1], [616, 2], [629, 2], [630, 3], [720, 3]];
  for (const [score, points] of cases) assert.equal(expectedMerit(50, score), points, `50m score ${score}`);
});

test("30m merit thresholds and boundary values", () => {
  const cases = [[619, 0], [620, 1], [639, 1], [640, 2], [659, 2], [660, 3], [720, 3]];
  for (const [score, points] of cases) assert.equal(expectedMerit(30, score), points, `30m score ${score}`);
});

test("unsupported distances do not award scoring merit", () => {
  for (const distance of [60, 40, 20, 100]) {
    assert.equal(expectedMerit(distance, 720), 0);
  }
});

test("database trigger uses the same merit thresholds", () => {
  for (const [distance, thresholds] of [
    [70, [640, 630, 620, 611, 600]],
    [50, [630, 616, 600]],
    [30, [660, 640, 620]],
  ]) {
    const section = meritSql.split(`when v_distance = ${distance} then`)[1]?.split(/when v_distance =|else 0\s+end/)[0] ?? "";
    assert.ok(section, `SQL branch exists for ${distance}m`);
    for (const threshold of thresholds) {
      assert.match(section, new RegExp(`when v_total_score >= ${threshold} then`));
    }
  }
});

test("merit waits for all 12 ends and 72 arrows and all ends to be verified", () => {
  assert.match(meritSql, /v_end_count = 12 and v_arrow_count = 72/);
  assert.match(meritSql, /bool_and\(se\.verified_at is not null\)/);
  assert.match(meritSql, /case when v_all_verified then 'approved' else 'pending' end/);
});

test("one review and one ledger entry per athlete, session and distance", () => {
  assert.match(meritSql, /unique \(camp_id, participant_id, session_id, distance_m\)/);
  assert.match(meritSql, /on conflict \(camp_id, participant_id, session_id, distance_m\)/);
  assert.match(meritSql, /on conflict \(camp_id, participant_id, event_type, source_key\)/);
});

test("scorecard database constraint allows only two sets and six arrows per end", () => {
  assert.match(formatSql, /check \(set_number >= 1 and set_number <= 2\)/);
  assert.match(formatSql, /jsonb_array_length\(arrow_scores\) = 6/);
});

test("athlete score endpoint rejects set 3 and invalid end numbers", () => {
  assert.match(publicEndpoint, /setNumber < 1 \|\| setNumber > 2/);
  assert.match(publicEndpoint, /endNumber < 1 \|\| endNumber > 6/);
});

test("athlete score endpoint requires exactly six integer arrow scores from 0 to 10", () => {
  assert.match(publicEndpoint, /arrowScores\.length !== 6/);
  assert.match(publicEndpoint, /Number\.isInteger\(value\) && Number\(value\) >= 0 && Number\(value\) <= 10/);
});

test("athlete cannot edit an end after coach verification", () => {
  assert.match(publicEndpoint, /if \(existing\?\.verified_at\)/);
  assert.match(publicEndpoint, /\.is\("verified_at", null\)/);
});
