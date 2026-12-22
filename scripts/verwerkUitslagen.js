// Run the latest season in docs/assets/data/kalender.json:
//   npm run generate:data
// Generate a specific season (older seasons default to old/data_<season>):
//   npm run generate:data -- --season 2025-2026
// Override the output or input folder when needed:
//   npm run generate:data -- --season 2026-2027 --output-dir docs/assets/data
//   npm run generate:data -- --season 2026-2027 --input-dir input/data_2026_2027
// Set bonusPerOntbrekendeSpeler on a calendar entry to override the default of 1.
// Each member of a smaller group receives this bonus per missing player,
// compared with the largest group on that date.

const fs = require("fs");
const path = require("path");
const csv = require("csv-parser");

const usage = `Usage:
  npm run generate:data
  npm run generate:data -- --season YYYY-YYYY

Options:
  --season       Season to generate (default: latest season in the site calendar)
  --input-dir    Input folder (default: input/data_YYYY_YYYY)
  --output-dir   Output folder (default: site data for latest season, archive folder otherwise)
  --calendar     Optional calendar JSON path; otherwise a matching season calendar is found
  --help         Show this help

Examples:
  npm run generate:data
  npm run generate:data -- --season 2025-2026
  npm run generate:data -- --season 2026-2027 --output-dir docs/assets/data`;

const rootDir = path.resolve(__dirname, "..");
const options = parseArgs(process.argv.slice(2));

if (options.help) {
  console.log(usage);
  process.exit(0);
}

const siteCalendarPath = path.join(
  rootDir,
  "docs",
  "assets",
  "data",
  "kalender.json",
);
const siteCalendar = readCalendarFile(siteCalendarPath);
const latestSeason = getLatestSeason(siteCalendar);
const season = options.season || latestSeason;
const seasonFolder = season.replace("-", "_");
const inputDir = path.resolve(
  rootDir,
  options.inputDir || path.join("input", `data_${seasonFolder}`),
);
const defaultOutputDir =
  season === latestSeason
    ? path.join("docs", "assets", "data")
    : path.join("old", `data_${seasonFolder}`);
const outputDir = path.resolve(rootDir, options.outputDir || defaultOutputDir);
const uitslagenPad = path.join(inputDir, "uitslagen.csv");
const boetesPad = path.join(inputDir, "boetes.csv");
const scoresPad = path.join(inputDir, "hoogste_worp.csv");
const spelersPad = path.join(outputDir, "spelers.json");
const ranglijstenPad = path.join(outputDir, "ranglijsten.json");

const uitslagen = [];
const spelers = [];
const gespeeldeMatchIds = new Set();
const ranglijsten = [];
const kalender = loadCalendar();

function isValidSeason(value) {
  const match = /^(\d{4})-(\d{4})$/.exec(value || "");
  return match && Number(match[2]) === Number(match[1]) + 1;
}

function readCalendarFile(calendarPath) {
  const calendarData = JSON.parse(fs.readFileSync(calendarPath, "utf8"));
  if (!Array.isArray(calendarData)) {
    throw new Error(`Calendar must contain a JSON array: ${calendarPath}`);
  }

  return calendarData;
}

function getLatestSeason(calendarData) {
  const seasons = [
    ...new Set(
      calendarData
        .map((item) => item.seizoen)
        .filter((value) => isValidSeason(value)),
    ),
  ];

  if (seasons.length === 0) {
    throw new Error(`No valid seasons found in ${siteCalendarPath}`);
  }

  return seasons.sort(
    (a, b) => Number(b.slice(0, 4)) - Number(a.slice(0, 4)),
  )[0];
}

function parseArgs(args) {
  const parsed = {};

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];

    if (argument === "--help" || argument === "-h") {
      return { help: true };
    }

    if (!["--season", "--input-dir", "--output-dir", "--calendar"].includes(argument)) {
      throw new Error(`Unknown option: ${argument}\n\n${usage}`);
    }

    const value = args[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for ${argument}\n\n${usage}`);
    }

    const key = {
      "--season": "season",
      "--input-dir": "inputDir",
      "--output-dir": "outputDir",
      "--calendar": "calendar",
    }[argument];

    parsed[key] = value;
    index += 1;
  }

  if (parsed.season && !isValidSeason(parsed.season)) {
    throw new Error(`Invalid season "${parsed.season}". Use a format like 2026-2027.`);
  }

  return parsed;
}

function loadCalendar() {
  const seasonFolderName = `data_${seasonFolder}`;
  const candidates = options.calendar
    ? [path.resolve(rootDir, options.calendar)]
    : [
        path.join(inputDir, "kalender.json"),
        path.join(rootDir, "docs", "assets", "data", "kalender.json"),
        path.join(rootDir, "old", seasonFolderName, "kalender.json"),
      ];

  for (const calendarPath of [...new Set(candidates)]) {
    if (!fs.existsSync(calendarPath)) continue;

    const calendarData = readCalendarFile(calendarPath);
    const seasonCalendar = calendarData.filter((item) => item.seizoen === season);
    if (seasonCalendar.length > 0) {
      for (const item of seasonCalendar) {
        if (
          item.bonusPerOntbrekendeSpeler !== undefined &&
          (!Number.isSafeInteger(item.bonusPerOntbrekendeSpeler) ||
            item.bonusPerOntbrekendeSpeler < 0)
        ) {
          throw new Error(
            `${calendarPath}, ${item.datum}: bonusPerOntbrekendeSpeler must be a non-negative whole number.`,
          );
        }
      }

      return seasonCalendar;
    }
  }

  throw new Error(
    `No calendar entries found for ${season}. Use --calendar to specify the correct calendar file.`,
  );
}

function convertDate(dateStr, source, rowNumber) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateStr || "");
  if (!match) {
    throw new Error(`${source}, row ${rowNumber}: expected date in dd/MM/yyyy format.`);
  }

  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));

  if (
    parsedDate.getUTCFullYear() !== year ||
    parsedDate.getUTCMonth() !== month - 1 ||
    parsedDate.getUTCDate() !== day
  ) {
    throw new Error(`${source}, row ${rowNumber}: invalid date "${dateStr}".`);
  }

  const [seasonStart, seasonEnd] = season.split("-").map(Number);
  const belongsToSeason =
    (year === seasonStart && month >= 8) ||
    (year === seasonEnd && month <= 7);

  if (!belongsToSeason) {
    throw new Error(
      `${source}, row ${rowNumber}: date "${dateStr}" is outside season ${season}.`,
    );
  }

  return `${yearText}-${monthText}-${dayText}`;
}

function parseInteger(value, field, source, rowNumber) {
  if (!/^\d+$/.test(String(value ?? ""))) {
    throw new Error(`${source}, row ${rowNumber}: "${field}" must be a whole number.`);
  }

  return Number(value);
}

function requireText(value, field, source, rowNumber) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${source}, row ${rowNumber}: "${field}" is required.`);
  }

  return value.trim();
}

function readCsv(filePath) {
  return new Promise((resolve, reject) => {
    const rows = [];

    fs.createReadStream(filePath)
      .pipe(
        csv({
          separator: ";",
          mapHeaders: ({ header }) => header.toLowerCase(),
        }),
      )
      .on("data", (row) => rows.push(row))
      .on("end", () => resolve(rows))
      .on("error", reject);
  });
}

function magPuntenKrijgen(speler, inhaalDatum, kalender) {
  if (!speler.matchen || speler.matchen.length === 0) return false;

  // Alle speeldagen vóór de inhaaldatum
  const eerdereSpeeldagen = kalender
    .filter(k => k.type === "speeldag" && k.datum < inhaalDatum)
    .map(k => k.datum);

  // Op welke speeldagen was de speler aanwezig?
  // (minstens 1 match op die speeldag)
  const aanwezigeSpeeldagen = new Set(
    speler.matchen
      .filter(m =>
        kalender.find(k => k.datum === m.datum)?.type === "speeldag"
      )
      .map(m => m.datum)
  );

  // Speeldagen waarop de speler volledig afwezig was
  const gemisteSpeeldagen = eerdereSpeeldagen.filter(
    d => !aanwezigeSpeeldagen.has(d)
  ).length;

  // Hoeveel inhaalmatches telden al mee als compensatie?
  // const gebruikteInhaalMatches = speler.matchen.filter(
  //   m =>
  //     m.datum < inhaalDatum &&
  //     m.puntenTellen === true &&
  //     kalender.find(k => k.datum === m.datum)?.type === "inhaal"
  // ).length;
  const gebruikteInhaaldagen = new Set(
  speler.matchen
    .filter(
      m =>
        m.puntenTellen &&
        kalender.find(k => k.datum === m.datum)?.type === "inhaal" &&
        m.datum < inhaalDatum
    )
    .map(m => m.datum)
).size;

  // Mag punten krijgen zolang er nog gemiste speeldagen te compenseren zijn
  // return gebruikteInhaalMatches < gemisteSpeeldagen;
  return gebruikteInhaaldagen < gemisteSpeeldagen;
}


function genereerMatchID(datum, speler1, speler2, score1, score2) {
  const spelersSorted = [speler1, speler2].sort();
  const scores =
    speler1 < speler2 ? `${score1}-${score2}` : `${score2}-${score1}`;
  // return `${datum}_${spelersSorted[0]}_vs_${spelersSorted[1]}_${scores}`;
  return `${datum}_${speler1}_vs_${speler2}_${score1}-${score2}`;
}

function parseMatchID(matchID) {
  // matchID = "2025-09-20_Chris_vs_Diego_2-1"
  const eersteUnderscore = matchID.indexOf("_");
  if (eersteUnderscore === -1) return null;

  const datum = matchID.substring(0, eersteUnderscore); // "2025-09-20"
  const rest = matchID.substring(eersteUnderscore + 1); // "Chris_vs_Diego_2-1"

  const laatsteUnderscore = rest.lastIndexOf("_");
  if (laatsteUnderscore === -1) return null;

  const spelersPart = rest.substring(0, laatsteUnderscore); // "Chris_vs_Diego"
  const scoresPart = rest.substring(laatsteUnderscore + 1); // "2-1"

  const vsIndex = spelersPart.indexOf("_vs_");
  if (vsIndex === -1) return null;

  const speler1 = spelersPart.substring(0, vsIndex);
  const speler2 = spelersPart.substring(vsIndex + 4); // "_vs_" is 4 chars

  const [score1, score2] = scoresPart.split("-").map(Number);

  return { datum, speler1, speler2, score1, score2 };
}

function updateSpeler(
  naam,
  gewonnen,
  verloren,
  legsPlus,
  legsMin,
  tegenstander,
  uitslag,
  datum,
  groep,
  matchId,
  puntenTellen = true,
) {
  let speler = spelers.find((s) => s.naam === naam);
  if (!speler) {
    speler = {
      naam,
      gespeeld: 0,
      gewonnen: 0,
      verloren: 0,
      legsPlus: 0,
      legsMin: 0,
      punten: 0,
      matchen: [],
      boetes: [],
      hoogsteWorpen: [],
      hoogsteUitworpen: [],
      vorigeData: {
        gespeeld: 0,
        gewonnen: 0,
        verloren: 0,
        legsPlus: 0,
        legsMin: 0,
        punten: 0,
      },
    };
    spelers.push(speler);
  }

  const bestaatAl = speler.matchen.some((m) => m.id === matchId);
  if (bestaatAl) return;

  if (puntenTellen) {
    // Update Vorige Data
    // speler.vorigeData.gespeeld = speler.gespeeld
    // speler.vorigeData.gewonnen = speler.gewonnen
    // speler.vorigeData.verloren = speler.verloren
    // speler.vorigeData.legsPlus = speler.legsPlus
    // speler.vorigeData.legsMin = speler.legsMin
    // speler.vorigeData.punten = speler.punten

    // Update Current Data
    speler.gespeeld += 1;
    speler.gewonnen += gewonnen;
    speler.verloren += verloren;
    speler.legsPlus += parseInt(legsPlus);
    speler.legsMin += parseInt(legsMin);
    speler.punten += parseInt(legsPlus);
  }

  const pulledMatch = parseMatchID(matchId);
  const pulledUitlsag = `${pulledMatch.score1}-${pulledMatch.score2}`;

  speler.matchen.push({
    id: matchId,
    datum: datum,
    thuis: pulledMatch.speler1,
    uit: pulledMatch.speler2,
    uitslag: pulledUitlsag,
    groep,
    puntenTellen,
  });
}

function genereerRanglijstenPerSpeeldag() {
  const uitslagenPerDatum = uitslagen.reduce((acc, row) => {
    if (!acc[row.datum]) acc[row.datum] = [];
    acc[row.datum].push(row);
    return acc;
  }, {});

  const datumsGesorteerd = Object.keys(uitslagenPerDatum).sort();

  datumsGesorteerd.forEach((datum) => {
    const dagUitslagen = uitslagenPerDatum[datum];
    const bonusPerOntbrekendeSpeler =
      kalender.find((item) => item.datum === datum)?.bonusPerOntbrekendeSpeler ?? 1;

    spelers.forEach((speler) => {
      speler.vorigeData = {
        gespeeld: speler.gespeeld,
        gewonnen: speler.gewonnen,
        verloren: speler.verloren,
        legsPlus: speler.legsPlus,
        legsMin: speler.legsMin,
        punten: speler.punten,
      };
    });

    dagUitslagen.forEach((row) => {
      const { speler1, speler2, score1, score2, groep } = row;
      const matchId = genereerMatchID(datum, speler1, speler2, score1, score2);

      if (gespeeldeMatchIds.has(matchId)) return;
      gespeeldeMatchIds.add(matchId);

      const uitslag1 = `${score1}-${score2}`;
      const uitslag2 = `${score2}-${score1}`;

      const isInhaal =
        kalender.find((k) => k.datum === datum)?.type === "inhaal";

      const speler1Obj = spelers.find((s) => s.naam === speler1) || {
        matchen: [],
      };
      const speler2Obj = spelers.find((s) => s.naam === speler2) || {
        matchen: [],
      };

      const speler1MagPunten =
        !isInhaal || magPuntenKrijgen(speler1Obj, datum, kalender);
      const speler2MagPunten =
        !isInhaal || magPuntenKrijgen(speler2Obj, datum, kalender);

      updateSpeler(
        speler1,
        score1 > score2 ? 1 : 0,
        score1 < score2 ? 1 : 0,
        score1,
        score2,
        speler2,
        uitslag1,
        datum,
        groep,
        matchId,
        speler1MagPunten,
      );
      updateSpeler(
        speler2,
        score2 > score1 ? 1 : 0,
        score2 < score1 ? 1 : 0,
        score2,
        score1,
        speler1,
        uitslag2,
        datum,
        groep,
        matchId,
        speler2MagPunten,
      );
    });

    //Extra logica voor oneven groepen
    const groepenMap = {};
    dagUitslagen.forEach((row) => {
      if (!groepenMap[row.groep]) groepenMap[row.groep] = new Set();
      groepenMap[row.groep].add(row.speler1);
      groepenMap[row.groep].add(row.speler2);
    });

    const grootsteGroep = Math.max(
      ...Object.values(groepenMap).map((set) => set.size),
    );
    // 2. Check welke groepen minder dan 4 spelers hadden
    console.log("DATUM", datum);
    Object.entries(groepenMap).forEach(([groep, spelersSet]) => {
      console.log(
        groep,
        spelersSet.size,
        [...spelersSet].sort()
      );
      const verschil = grootsteGroep - spelersSet.size;
      if (verschil > 0) {
        spelersSet.forEach((naam) => {
          const byeId = `${datum}_${groep}_${naam}_bye_${verschil}`;
          const speler = spelers.find((s) => s.naam === naam);
          if (speler && !speler.matchen.some((m) => m.id === byeId)) {
            speler.punten += verschil * bonusPerOntbrekendeSpeler;
            
            // if (naam === "Ewoud" || naam === "Nico B") {
            //   console.log(
            //     datum,
            //     naam,
            //     "bonus",
            //     verschil
            //   );
            // }
          }
        });
      }
    });

    const gesorteerd = [...spelers].sort((a, b) => b.punten - a.punten);
    const klassement = gesorteerd.map((speler, index) => ({
      naam: speler.naam,
      positie: index + 1,
      punten: speler.punten,
    }));

    ranglijsten.push({
      datum,
      klassement,
    });
  });
}

function updateBoete(naam, datum, hoeveelheid, boeteId, spelers) {
  let speler = spelers.find((s) => s.naam === naam);
  if (!speler) {
    // speler = {
    //   naam,
    //   gespeeld: 0,
    //   gewonnen: 0,
    //   verloren: 0,
    //   legsPlus: 0,
    //   legsMin: 0,
    //   punten: 0,
    //   matchen: [],
    //   boetes: [],
    //   hoogsteWorpen: [],
    //   hoogsteUitworpen: []
    // };
    // spelers.push(speler);
    console.log("Speler niet gevonden:", naam);
    return
  }

  speler.boetes.push({
    id: boeteId,
    datum,
    hoeveelheid: parseInt(hoeveelheid, 10),
  });
}

function updateHoogsteScores(scoreData, spelers) {
  scoreData.forEach(({ datum, speler, score, type, hoeveelheid }) => {
    let spelerObj = spelers.find((s) => s.naam === speler);
    if (!spelerObj) {
      spelerObj = {
        naam: speler,
        gespeeld: 0,
        gewonnen: 0,
        verloren: 0,
        legsPlus: 0,
        legsMin: 0,
        punten: 0,
        matchen: [],
        boetes: [],
        hoogsteWorpen: [],
        hoogsteUitworpen: [],
      };
      spelers.push(spelerObj);
    }

    const targetList = type === "worp" ? "hoogsteWorpen" : "hoogsteUitworpen";

    if (!spelerObj[targetList]) spelerObj[targetList] = [];

    const bestaat = spelerObj[targetList].some(
      (entry) =>
        entry.datum === datum &&
        entry.score === score &&
        entry.hoeveelheid === hoeveelheid,
    );
    if (!bestaat) {
      spelerObj[targetList].push({ datum, score, hoeveelheid });
    }

    // for (let i = 0; i < hoeveelheid; i++) {        //Alernative, ipv 3x als hoeveelheid kun je ook gwn 3 entries
    //   spelerObj[targetList].push({ datum, score });
    // }
  });
}

async function run() {
  const uitslagenRows = await readCsv(uitslagenPad);
  uitslagenRows.forEach((row, index) => {
    const rowNumber = index + 2;
    uitslagen.push({
      datum: convertDate(row.datum, uitslagenPad, rowNumber),
      speler1: requireText(row.speler1, "speler1", uitslagenPad, rowNumber),
      speler2: requireText(row.speler2, "speler2", uitslagenPad, rowNumber),
      score1: parseInteger(row.score1, "score1", uitslagenPad, rowNumber),
      score2: parseInteger(row.score2, "score2", uitslagenPad, rowNumber),
      groep: row.groep?.trim() || null,
    });
  });

  genereerRanglijstenPerSpeeldag();

  const boetesRows = await readCsv(boetesPad);
  boetesRows.forEach((row, index) => {
    const rowNumber = index + 2;
    const datum = convertDate(row.datum, boetesPad, rowNumber);
    const speler = requireText(row.speler, "speler", boetesPad, rowNumber);
    const hoeveelheid = parseInteger(
      row.hoeveelheid,
      "hoeveelheid",
      boetesPad,
      rowNumber,
    );
    const boeteId = `${datum}_${speler}_${rowNumber}`;
    updateBoete(speler, datum, hoeveelheid, boeteId, spelers);
  });

  const scoresRows = await readCsv(scoresPad);
  const scores = scoresRows.map((row, index) => {
    const rowNumber = index + 2;
    const type = requireText(row.type, "type", scoresPad, rowNumber).toLowerCase();

    if (type !== "worp" && type !== "uitworp") {
      throw new Error(
        `${scoresPad}, row ${rowNumber}: type must be "worp" or "uitworp".`,
      );
    }

    return {
      datum: convertDate(row.datum, scoresPad, rowNumber),
      speler: requireText(row.speler, "speler", scoresPad, rowNumber),
      score: parseInteger(row.score, "score", scoresPad, rowNumber),
      hoeveelheid: parseInteger(
        row.hoeveelheid,
        "hoeveelheid",
        scoresPad,
        rowNumber,
      ),
      type,
    };
  });

  updateHoogsteScores(scores, spelers);

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(spelersPad, JSON.stringify(spelers, null, 2));
  fs.writeFileSync(ranglijstenPad, JSON.stringify(ranglijsten, null, 2));

  console.log(
    `✔ ${season}: spelers.json en ranglijsten.json geschreven naar ${outputDir}`,
  );
}

run().catch((error) => {
  console.error(`❌ Fout bij verwerken seizoen ${season}:`, error.message);
  process.exitCode = 1;
});
