import express from "express";
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

if (!existsSync("data")) mkdirSync("data", { recursive: true });

const app = express();
app.use(express.json());
app.use(express.static("public"));

// --- Database setup ---

const db = new Database(path.join("data", "v-baby.db"));
db.pragma("journal_mode = WAL");
db.pragma("busy_timeout = 5000");

db.exec(`
	CREATE TABLE IF NOT EXISTS characters (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		traits TEXT NOT NULL,
		parent1_id TEXT,
		parent2_id TEXT,
		is_baby INTEGER NOT NULL DEFAULT 0,
		growth_start_ms INTEGER,
		growth_ms INTEGER NOT NULL DEFAULT 86400000,
		paused INTEGER NOT NULL DEFAULT 0,
		paused_ms INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE IF NOT EXISTS growth_requests (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		baby_id TEXT NOT NULL,
		requester_id TEXT NOT NULL,
		request_type TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		FOREIGN KEY (baby_id) REFERENCES characters(id),
		FOREIGN KEY (requester_id) REFERENCES characters(id)
	);
`);

// --- Helpers ---

const GROWTH_MS = parseInt(process.env.GROWTH_MS || "86400000", 10);

function parseTraits(str) {
	return str
		.split(",")
		.map((t) => t.trim())
		.filter(Boolean)
		.filter((t) => t.length <= 30);
}

function randomTrait(exclude) {
	const pool = [
		"fire", "water", "earth", "wind", "thunder",
		"light", "shadow", "arcane",
		"brave", "wise", "fast", "strong", "lucky",
		"cunning", "gentle", "fierce", "loyal",
		"resilient", "curious", "stoic", "wild",
	];
	const candidates = pool.filter((t) => !exclude.has(t));
	if (candidates.length === 0) return null;
	return candidates[Math.floor(Math.random() * candidates.length)];
}

function enrich(character) {
	if (!character) return null;
	const traits = parseTraits(character.traits);
	let remaining_seconds = null;

	if (character.is_baby && character.paused === 0) {
		const elapsed = Date.now() - character.growth_start_ms - character.paused_ms;
		remaining_seconds = Math.max(0, Math.ceil((character.growth_ms - elapsed) / 1000));
	} else if (character.is_baby) {
		remaining_seconds = Math.max(0, Math.ceil((character.growth_ms - character.paused_ms) / 1000));
	}

	let parent1_name = null, parent2_name = null;
	if (character.parent1_id) {
		parent1_name = db.prepare("SELECT name FROM characters WHERE id = ?").get(character.parent1_id)?.name;
	}
	if (character.parent2_id) {
		parent2_name = db.prepare("SELECT name FROM characters WHERE id = ?").get(character.parent2_id)?.name;
	}

	const is_grown = character.is_baby && !character.paused && remaining_seconds !== null && remaining_seconds <= 0;
	return { ...character, traits, remaining_seconds, parent1_name, parent2_name, is_grown };
}

// --- API Routes ---

// List all characters
app.get("/api/characters", (_req, res) => {
	const rows = db.prepare("SELECT * FROM characters ORDER BY created_at ASC").all();
	res.json(rows.map(enrich));
});

// Create character
app.post("/api/characters", (req, res) => {
	const { name, traits } = req.body;
	if (!name?.trim()) return res.status(400).json({ error: "Name is required" });

	const id = randomUUID();
	const traitList = Array.isArray(traits)
		? traits.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
		: [];

	if (traitList.length < 1) return res.status(400).json({ error: "At least 1 trait required" });
	if (traitList.length > 10) return res.status(400).json({ error: "Max 10 traits" });

	db.prepare(`
		INSERT INTO characters (id, name, traits, is_baby, growth_ms, created_at)
		VALUES (?, ?, ?, 0, 0, ?)
	`).run(id, name.trim(), traitList.join(","), Date.now());

	res.json(enrich(db.prepare("SELECT * FROM characters WHERE id = ?").get(id)));
});

// Breed two characters
app.post("/api/breed", (req, res) => {
	const { parent1_id, parent2_id, name, traits } = req.body;
	if (!parent1_id || !parent2_id || parent1_id === parent2_id) {
		return res.status(400).json({ error: "Two different parents required" });
	}
	if (!name?.trim()) return res.status(400).json({ error: "Baby name is required" });

	const p1 = db.prepare("SELECT * FROM characters WHERE id = ?").get(parent1_id);
	const p2 = db.prepare("SELECT * FROM characters WHERE id = ?").get(parent2_id);
	if (!p1 || !p2) return res.status(404).json({ error: "Parent not found" });

	// Inherit traits from parents
	const p1Traits = parseTraits(p1.traits);
	const p2Traits = parseTraits(p2.traits);
	const babyTraits = new Set();

	for (const t of p1Traits) { if (Math.random() < 0.7) babyTraits.add(t); }
	for (const t of p2Traits) { if (Math.random() < 0.7) babyTraits.add(t); }

	// Guarantee at least 1 from each parent
	if (babyTraits.size === 0 || (!babyTraits.has(p1Traits[0]) && Math.random() < 0.5)) {
		babyTraits.add(p1Traits[Math.floor(Math.random() * p1Traits.length)]);
	}
	if (!babyTraits.has(p2Traits[0]) && Math.random() < 0.5) {
		babyTraits.add(p2Traits[Math.floor(Math.random() * p2Traits.length)]);
	}

	// Chance of a random novel trait
	if (Math.random() < 0.3) {
		const novel = randomTrait(babyTraits);
		if (novel) babyTraits.add(novel);
	}

	// If user provided explicit traits, merge them
	if (Array.isArray(traits)) {
		for (const t of traits) babyTraits.add(String(t).trim().toLowerCase());
	}

	const id = randomUUID();
	const now = Date.now();

	db.prepare(`
		INSERT INTO characters (id, name, traits, parent1_id, parent2_id, is_baby, growth_start_ms, growth_ms, created_at)
		VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
	`).run(id, name.trim(), [...babyTraits].join(","), parent1_id, parent2_id, now, GROWTH_MS, now);

	res.json(enrich(db.prepare("SELECT * FROM characters WHERE id = ?").get(id)));
});

// Request pause (needs both parents to agree)
app.post("/api/characters/:id/pause", (req, res) => {
	const { parent_id } = req.body;
	const baby = db.prepare("SELECT * FROM characters WHERE id = ?").get(req.params.id);

	if (!baby) return res.status(404).json({ error: "Baby not found" });
	if (!baby.is_baby) return res.status(400).json({ error: "Character is not a baby" });
	if (baby.parent1_id !== parent_id && baby.parent2_id !== parent_id) {
		return res.status(403).json({ error: "Only a parent can request pause" });
	}

	// Already paused → no-op
	if (baby.paused) return res.json({ ...enrich(baby), message: "Already paused" });

	const otherId = parent_id === baby.parent1_id ? baby.parent2_id : baby.parent1_id;

	// Check for a matching pending request from the other parent
	const pending = db.prepare(
		"SELECT * FROM growth_requests WHERE baby_id = ? AND requester_id = ? AND request_type = 'pause'"
	).get(baby.id, otherId);

	if (pending) {
		const now = Date.now();
		const elapsed = now - baby.growth_start_ms - baby.paused_ms;
		db.prepare("DELETE FROM growth_requests WHERE baby_id = ?").run(baby.id);
		db.prepare("UPDATE characters SET paused = 1, paused_ms = paused_ms + ? WHERE id = ?")
			.run(elapsed, baby.id);
		return res.json({ ...enrich(db.prepare("SELECT * FROM characters WHERE id = ?").get(baby.id)), message: "Growth paused" });
	}

	// Cancel any pending resume request from this parent
	db.prepare("DELETE FROM growth_requests WHERE baby_id = ? AND requester_id = ? AND request_type = 'resume'")
		.run(baby.id, parent_id);

	// Create pending pause request
	const already = db.prepare("SELECT 1 FROM growth_requests WHERE baby_id = ? AND requester_id = ? AND request_type = 'pause'").get(baby.id, parent_id);
	if (!already) {
		db.prepare("INSERT INTO growth_requests (baby_id, requester_id, request_type, created_at) VALUES (?, ?, 'pause', ?)")
			.run(baby.id, parent_id, Date.now());
	}

	return res.json({ ...enrich(baby), message: "Pause requested. Waiting for co-parent." });
});

// Request resume (needs both parents to agree)
app.post("/api/characters/:id/resume", (req, res) => {
	const { parent_id } = req.body;
	const baby = db.prepare("SELECT * FROM characters WHERE id = ?").get(req.params.id);

	if (!baby) return res.status(404).json({ error: "Baby not found" });
	if (!baby.is_baby) return res.status(400).json({ error: "Character is not a baby" });
	if (baby.parent1_id !== parent_id && baby.parent2_id !== parent_id) {
		return res.status(403).json({ error: "Only a parent can request resume" });
	}

	if (!baby.paused) return res.json({ ...enrich(baby), message: "Already growing" });

	const otherId = parent_id === baby.parent1_id ? baby.parent2_id : baby.parent1_id;

	const pending = db.prepare(
		"SELECT * FROM growth_requests WHERE baby_id = ? AND requester_id = ? AND request_type = 'resume'"
	).get(baby.id, otherId);

	if (pending) {
		const now = Date.now();
		db.prepare("DELETE FROM growth_requests WHERE baby_id = ?").run(baby.id);
		db.prepare("UPDATE characters SET paused = 0, growth_start_ms = ? WHERE id = ?")
			.run(now - baby.paused_ms, baby.id);
		return res.json({ ...enrich(db.prepare("SELECT * FROM characters WHERE id = ?").get(baby.id)), message: "Growth resumed" });
	}

	// Cancel any pending pause from this parent
	db.prepare("DELETE FROM growth_requests WHERE baby_id = ? AND requester_id = ? AND request_type = 'pause'")
		.run(baby.id, parent_id);

	const already = db.prepare("SELECT 1 FROM growth_requests WHERE baby_id = ? AND requester_id = ? AND request_type = 'resume'").get(baby.id, parent_id);
	if (!already) {
		db.prepare("INSERT INTO growth_requests (baby_id, requester_id, request_type, created_at) VALUES (?, ?, 'resume', ?)")
			.run(baby.id, parent_id, Date.now());
	}

	return res.json({ ...enrich(baby), message: "Resume requested. Waiting for co-parent." });
});

// Pending growth requests for a baby
app.get("/api/characters/:id/requests", (req, res) => {
	const rows = db.prepare("SELECT * FROM growth_requests WHERE baby_id = ?").all(req.params.id);
	const enriched = rows.map((r) => {
		const requester = db.prepare("SELECT name FROM characters WHERE id = ?").get(r.requester_id);
		return { ...r, requester_name: requester?.name };
	});
	res.json(enriched);
});

// --- Start ---

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => {
	console.log(`v-baby server running on port ${PORT}`);
	console.log(`Growth time: ${GROWTH_MS}ms (${(GROWTH_MS / 3600000).toFixed(1)}h)`);
});
