let characters = [];
let lastFetch = 0;
let breedSelection = { parent1: null, parent2: null, traits: new Set() };

// --- API helpers ---

async function api(endpoint, body) {
	const opts = body
		? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
		: {};
	const res = await fetch("/api" + endpoint, opts);
	const data = await res.json();
	if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
	return data;
}

// --- Data ---

async function loadCharacters() {
	try {
		characters = await api("/characters");
		lastFetch = Date.now();
		render();
	} catch (e) {
		console.error("Failed to load:", e.message);
	}
}

// --- Formatting ---

function formatTime(totalSeconds) {
	if (totalSeconds == null || totalSeconds <= 0) return "Ready to grow up!";
	const h = Math.floor(totalSeconds / 3600);
	const m = Math.floor((totalSeconds % 3600) / 60);
	const s = totalSeconds % 60;
	const parts = [];
	if (h > 0) parts.push(`${h}h`);
	if (m > 0) parts.push(`${m}m`);
	parts.push(`${s}s`);
	return parts.join(" ");
}

function remainingSeconds(c) {
	if (!c.is_baby || c.is_grown) return 0;
	if (c.paused) {
		// Use remaining_seconds from server (accounts for paused time)
		return c.remaining_seconds ?? 0;
	}
	// Compute locally from last fetch for smooth countdown
	const elapsed = (Date.now() - lastFetch) / 1000;
	return Math.max(0, (c.remaining_seconds ?? 0) - Math.floor(elapsed));
}

// --- Render ---

function render() {
	const grid = document.getElementById("characters");
	const count = document.getElementById("char-count");
	count.textContent = `(${characters.length})`;

	if (characters.length === 0) {
		grid.innerHTML = `<p style="color:#666;grid-column:1/-1">No characters yet. Create one above!</p>`;
		return;
	}

	grid.innerHTML = characters.map((c) => {
		const isBaby = c.is_baby && !c.is_grown;
		const isGrown = c.is_grown;
		let badge, growthHtml = "", actionsHtml = "";

		if (isGrown) {
			badge = `<span class="card-badge grown">Grown</span>`;
		} else if (isBaby) {
			const secs = remainingSeconds(c);
			const totalMs = c.growth_ms || 86400000;
			const totalSec = totalMs / 1000;
			const progress = Math.max(0, Math.min(100, ((totalSec - secs) / totalSec) * 100));

			if (c.paused) {
				badge = `<span class="card-badge baby">Paused</span>`;
			} else {
				badge = `<span class="card-badge baby">Baby</span>`;
			}

			growthHtml = `
				<div class="growth-section">
					<div class="growth-label">${c.paused ? "Growth paused" : "Growing..."}</div>
					<div class="growth-bar">
						<div class="growth-fill ${c.paused ? "paused" : "growing"}" style="width:${progress}%"></div>
					</div>
					<div class="growth-time">${formatTime(secs)}</div>
				</div>`;
		} else {
			badge = `<span class="card-badge adult">Adult</span>`;
		}

		// Parents
		let parentsHtml = "";
		if (c.parent1_name || c.parent2_name) {
			parentsHtml = `<div class="card-parents">Parents: ${c.parent1_name || "?"} &amp; ${c.parent2_name || "?"}</div>`;
		}

		// Traits
		const traitsHtml = c.traits.map((t) => `<span class="trait">${t}</span>`).join("");

		// Actions
		if (isBaby) {
			actionsHtml = buildBabyActions(c);
		} else {
			actionsHtml = `<button class="small secondary" onclick="selectBreed('${c.id}')">Select for breeding</button>`;
		}

		return `
			<div class="char-card ${isBaby ? "baby" : ""}">
				<div class="card-header">
					<span class="card-name">${esc(c.name)}</span>
					${badge}
				</div>
				${parentsHtml}
				<div class="traits">${traitsHtml}</div>
				${growthHtml}
				<div class="card-actions">${actionsHtml}</div>
			</div>`;
	}).join("");
}

function buildBabyActions(c) {
	const req = c.pending_request;
	const p1 = c.parent1_id, p2 = c.parent2_id;

	if (!p1 || !p2) return "";

	// Show actions for parent1 (left parent) and parent2 (right parent)
	let html = "";

	if (c.paused) {
		// Resume actions
		html += resumeButton(c, p1, "Parent 1");
		html += resumeButton(c, p2, "Parent 2");
	} else {
		// Pause actions
		html += pauseButton(c, p1, "Parent 1");
		html += pauseButton(c, p2, "Parent 2");
	}
	return html;
}

function pauseButton(c, parentId, label) {
	const reqs = c.requests || [];
	const myReq = reqs.find((r) => r.requester_id === parentId && r.request_type === "pause");
	const otherReq = reqs.find((r) => r.requester_id !== parentId && r.request_type === "pause");

	if (otherReq) {
		return `<button class="small" onclick="doAction('${c.id}','pause','${parentId}')">${label}: Confirm pause</button>`;
	}
	if (myReq) {
		return `<button class="small secondary" disabled>${label}: Requested…</button>`;
	}
	return `<button class="small secondary" onclick="doAction('${c.id}','pause','${parentId}')">${label}: Request pause</button>`;
}

function resumeButton(c, parentId, label) {
	const reqs = c.requests || [];
	const myReq = reqs.find((r) => r.requester_id === parentId && r.request_type === "resume");
	const otherReq = reqs.find((r) => r.requester_id !== parentId && r.request_type === "resume");

	if (otherReq) {
		return `<button class="small" onclick="doAction('${c.id}','resume','${parentId}')">${label}: Confirm resume</button>`;
	}
	if (myReq) {
		return `<button class="small secondary" disabled>${label}: Requested…</button>`;
	}
	return `<button class="small secondary" onclick="doAction('${c.id}','resume','${parentId}')">${label}: Request resume</button>`;
}

// --- Actions ---

async function doAction(babyId, type, parentId) {
	try {
		const result = await api(`/characters/${babyId}/${type}`, { parent_id: parentId });
		await loadRequests();
		render();
	} catch (e) {
		alert(e.message);
	}
}

async function loadRequests() {
	// Attach requests to each baby character
	for (const c of characters) {
		if (c.is_baby && !c.is_grown) {
			try {
				c.requests = await api(`/characters/${c.id}/requests`);
			} catch { c.requests = []; }
		}
	}
}

// --- Create character ---

document.getElementById("create-form").addEventListener("submit", async (e) => {
	e.preventDefault();
	const nameInput = document.getElementById("char-name");
	const traitsInput = document.getElementById("char-traits");

	try {
		await api("/characters", {
			name: nameInput.value.trim(),
			traits: traitsInput.value.split(",").map((t) => t.trim()).filter(Boolean),
		});
		nameInput.value = "";
		traitsInput.value = "";
		await loadCharacters();
	} catch (e) {
		alert(e.message);
	}
});

// --- Breeding ---

function selectBreed(charId) {
	if (breedSelection.parent1 === charId) {
		breedSelection.parent1 = null;
	} else if (breedSelection.parent2 === charId) {
		breedSelection.parent2 = null;
	} else if (!breedSelection.parent1) {
		breedSelection.parent1 = charId;
	} else if (!breedSelection.parent2 && charId !== breedSelection.parent1) {
		breedSelection.parent2 = charId;
	}

	if (breedSelection.parent1 && breedSelection.parent2) {
		openBreedModal();
	} else {
		render();
	}
}

function openBreedModal() {
	const p1 = characters.find((c) => c.id === breedSelection.parent1);
	const p2 = characters.find((c) => c.id === breedSelection.parent2);
	if (!p1 || !p2) return;

	document.getElementById("breed-parents").textContent = `${p1.name} × ${p2.name}`;
	document.getElementById("baby-name").value = "";
	document.getElementById("extra-traits").value = "";
	document.getElementById("breed-error").textContent = "";

	// Show inherited traits with toggle
	const allTraits = new Set([...p1.traits, ...p2.traits]);
	breedSelection.traits = new Set(allTraits);

	const picker = document.getElementById("breed-traits");
	picker.innerHTML = [...allTraits].map((t) => {
		const fromP1 = p1.traits.includes(t);
		const fromP2 = p2.traits.includes(t);
		const origin = fromP1 && fromP2 ? "both" : fromP1 ? p1.name : p2.name;
		return `<span class="trait selected" data-trait="${t}" onclick="toggleTrait(this)" title="From: ${origin}">${t}</span>`;
	}).join("");

	document.getElementById("breed-modal").classList.remove("hidden");
}

function toggleTrait(el) {
	const t = el.dataset.trait;
	if (breedSelection.traits.has(t)) {
		breedSelection.traits.delete(t);
		el.classList.remove("selected");
	} else {
		breedSelection.traits.add(t);
		el.classList.add("selected");
	}
}

document.getElementById("breed-confirm").addEventListener("click", async () => {
	const name = document.getElementById("baby-name").value.trim();
	const errorEl = document.getElementById("breed-error");

	if (!name) { errorEl.textContent = "Baby name is required"; return; }

	const extra = document.getElementById("extra-traits").value
		.split(",").map((t) => t.trim()).filter(Boolean);

	const traits = [...breedSelection.traits, ...extra];

	try {
		await api("/breed", {
			parent1_id: breedSelection.parent1,
			parent2_id: breedSelection.parent2,
			name,
			traits,
		});
		closeBreedModal();
		await loadCharacters();
	} catch (e) {
		errorEl.textContent = e.message;
	}
});

document.getElementById("breed-cancel").addEventListener("click", closeBreedModal);

function closeBreedModal() {
	document.getElementById("breed-modal").classList.add("hidden");
	breedSelection = { parent1: null, parent2: null, traits: new Set() };
}

// --- Utility ---

function esc(str) {
	const el = document.createElement("span");
	el.textContent = str;
	return el.innerHTML;
}

// --- Init ---

(async function init() {
	await loadCharacters();
	await loadRequests();
	render();

	// Update countdown every second
	setInterval(() => {
		const hasBaby = characters.some((c) => c.is_baby && !c.is_grown && !c.paused);
		if (hasBaby) render();
	}, 1000);

	// Re-fetch from server every 10 seconds (catches auto-grow, stale state)
	setInterval(loadCharacters, 10000);
})();
