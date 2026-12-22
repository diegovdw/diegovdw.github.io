const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

const scriptPath = path.join(__dirname, "verwerkUitslagen.js");

function generate(t, calendarEntries) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "darts-bonus-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const outputDir = path.join(directory, "output");
  const calendarPath = path.join(directory, "kalender.json");

  fs.writeFileSync(calendarPath, JSON.stringify(calendarEntries));
  const matches = ["Datum;Speler1;Score1;Score2;Speler2;Groep"];
  for (const entry of calendarEntries) {
    const date = entry.datum.split("-").reverse().join("/");
    matches.push(
      `${date};A;2;0;B;Groep1`,
      `${date};B;2;0;C;Groep1`,
      `${date};C;2;0;D;Groep1`,
      `${date};E;2;0;F;Groep2`,
      `${date};F;2;0;G;Groep2`,
      `${date};H;2;0;I;Groep3`,
    );
  }
  fs.writeFileSync(path.join(directory, "uitslagen.csv"), matches.join("\n"));
  fs.writeFileSync(path.join(directory, "boetes.csv"), "Datum;Speler;Hoeveelheid\n");
  fs.writeFileSync(
    path.join(directory, "hoogste_worp.csv"),
    "datum;speler;score;hoeveelheid;type\n",
  );

  const result = spawnSync(
    process.execPath,
    [
      scriptPath,
      "--season", "2026-2027",
      "--input-dir", directory,
      "--output-dir", outputDir,
      "--calendar", calendarPath,
    ],
    { encoding: "utf8" },
  );

  return { result, outputDir };
}

test("applies the daily bonus per missing player without changing match statistics", (t) => {
  const { result, outputDir } = generate(t, [
    { datum: "2026-09-18", seizoen: "2026-2027", type: "speeldag" },
    {
      datum: "2026-11-20",
      seizoen: "2026-2027",
      type: "speeldag",
      bonusPerOntbrekendeSpeler: 2,
    },
    { datum: "2026-12-18", seizoen: "2026-2027", type: "speeldag" },
  ]);
  assert.equal(result.status, 0, result.stderr);
  const players = JSON.parse(fs.readFileSync(path.join(outputDir, "spelers.json"), "utf8"));
  const rankings = JSON.parse(fs.readFileSync(path.join(outputDir, "ranglijsten.json"), "utf8"));
  const expectedBonuses = [1, 3, 4];

  rankings.forEach((ranking, index) => {
    const days = index + 1;
    for (const [name, legs, missingPlayers] of [
      ["A", 2, 0], ["B", 2, 0], ["C", 2, 0], ["D", 0, 0],
      ["E", 2, 1], ["F", 2, 1], ["G", 0, 1],
      ["H", 2, 2], ["I", 0, 2],
    ]) {
      assert.equal(
        ranking.klassement.find((player) => player.naam === name).punten,
        legs * days + missingPlayers * expectedBonuses[index],
        `${ranking.datum}: ${name}`,
      );
    }
  });

  const smallGroupPlayer = players.find((player) => player.naam === "H");
  assert.equal(smallGroupPlayer.gespeeld, 3);
  assert.equal(smallGroupPlayer.legsPlus, 6);
  assert.equal(smallGroupPlayer.vorigeData.punten, 10);
});

test("allows a zero bonus", (t) => {
  const { result, outputDir } = generate(t, [{
    datum: "2026-11-20",
    seizoen: "2026-2027",
    type: "speeldag",
    bonusPerOntbrekendeSpeler: 0,
  }]);
  assert.equal(result.status, 0, result.stderr);
  const players = JSON.parse(fs.readFileSync(path.join(outputDir, "spelers.json"), "utf8"));
  assert.equal(players.find((player) => player.naam === "H").punten, 2);
});

test("rejects invalid bonuses before writing output", async (t) => {
  for (const bonus of [-1, 1.5, "2", null]) {
    await t.test(JSON.stringify(bonus), (t) => {
      const { result, outputDir } = generate(t, [{
        datum: "2026-11-20",
        seizoen: "2026-2027",
        type: "speeldag",
        bonusPerOntbrekendeSpeler: bonus,
      }]);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /2026-11-20: bonusPerOntbrekendeSpeler/);
      assert.equal(fs.existsSync(outputDir), false);
    });
  }
});
