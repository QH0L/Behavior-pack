import { world, system, ItemStack, EntitySwingSource, Player, EquipmentSlot, InputButton, EnchantmentType, ItemLockMode, CustomCommandStatus, CustomCommandParamType, CustomCommandSource, CommandPermissionLevel } from "@minecraft/server";
import { ModalFormData, ActionFormData } from "@minecraft/server-ui";
import "./scriptEvent.js"
import "./debug.js"

console.warn(world.beforeEvents.playerPlaceBlock);

const objectives = ["world", "health", "level", "xpEarnedCurrentLevel", "totalXpNeededToNextLevel", "xpNeededToNextLevel", "x", "y", "z", "viewX", "viewY", "viewZ", "disable_message", "selectedSlot", 'velocity', 'damageDealt', 'playerUUID', 'knockbackX', 'knockbackY', 'disable_interact_with_entity', 'disable_item_pickup', 'disable_interact_with_block', 'disable_hurt_with_entity', 'disable_place_block', 'disable_break_block', 'riderSeat', 'moonPhase', 'tpX', 'tpY', 'tpZ', 'spawnX', 'spawnY', 'spawnZ', 'applyKBX', 'applyKBZ', 'applyKBV', 'damageTaken', 'airSupply', 'hunger', 'vectorX', 'vectorY', 'vectorZ', 'vectorXaxis', 'vectorYaxis', 'vectorZaxis'];
world.afterEvents.worldLoad.subscribe(() => {
    for (const objective of objectives) {
        if (!world.scoreboard.getObjective(objective)) {
            world.scoreboard.addObjective(objective, objective)
        }
    }
});
const dimensions = ['nether', 'overworld', 'the_end'];
Object.defineProperty(Player.prototype, 'isCrawling', {
    get() {
        const distance = this.getHeadLocation().y - this.location.y
        return distance < 0.31 && !this.isSwimming && !this.isGliding && !this.isSleeping;
    }
});
function checkDisable(ev, action, obj, target) {
    const player = ev.player ?? ev.sender ?? ev.damageSource?.damagingEntity ?? ev.entity;
    const blockType = target?.replace('minecraft:', '') ?? null;
    if (!player?.hasTag) return;
    if (player && player.hasTag(`disable:${action}`) || (blockType && player.hasTag(`disable:${action}(${blockType})`))) {
        ev.cancel = true;
        return true;
    }
    if (!obj) return false;
    const disabledBlocks = world.scoreboard.getObjective(obj);
    const blocks = disabledBlocks.getParticipants().map(block => block.displayName);
    if (blocks.includes(blockType)) {
        ev.cancel = true;
        return true;
    }
    return false;
}

function addScores(p, amounts, objectives) {
    for (let i = 0; i < amounts.length; i++) {
        setScore(p, objectives[i], amounts[i]);
    }
}

function removeScores(p, objectives) {
    system.runTimeout(() => {
        objectives.forEach(obj => {
            removeScore(p, obj);
        })
    }, 1)
}

const getTpScore = (p, o) => {
    try {
        return world.scoreboard.getObjective(o)?.getScores().find(par => par.participant.getEntity() == p)?.score ?? NaN;
    } catch (error) {
        return NaN
    }
}
const removeScore = (p, o) => {
    world.scoreboard.getObjective(o)?.removeParticipant(p);
}
const setScore = (p, o, a) => {
    let objective = world.scoreboard.getObjective(o);
    if (!objective) {
        objective = world.scoreboard.addObjective(o, o);
    }
    objective.setScore(p, a)
}
function handleBlockEvent(player, id, action, location, dimension = null) {
    const { x, y, z } = location;
    system.run(() => {
        addScores(player, [x, y, z], [`${action}X`, `${action}Y`, `${action}Z`]);
        player.addTag(action + ':' + id);
        player.addTag(action);
        removeTag(player, action);
        removeScores(player, [`${action}X`, `${action}Y`, `${action}Z`]);
    });
}
function rideableFunction(isRiding, player) {
    const seatObjective = world.scoreboard.getObjective('riderSeat');
    const lastTags = player.getTags().filter(tag => tag.startsWith('isRiding'));
    const lastId = lastTags.find(tag => tag.startsWith('isRiding:'))?.slice(9);
    const lastNameTag = lastTags.find(tag => tag.startsWith('isRidingNameTag:'))?.slice(16);

    if (isRiding) {
        const entity = isRiding.entityRidingOn;
        const currentId = entity.typeId.replace('minecraft:', '');
        const currentNameTag = entity.nameTag;

        if (lastId !== currentId || lastNameTag !== currentNameTag) {
            lastTags.forEach(tag => player.removeTag(tag));
        }

        const riders = entity.getComponent('rideable').getRiders();
        const riderIndex = riders.findIndex(rider => rider.id === player.id);
        player.addTag(`isRiding:${currentId}`);
        player.addTag('isRiding');
        if (currentNameTag) player.addTag(`isRidingNameTag:${currentNameTag}`);
        seatObjective?.setScore(player, riderIndex);
    } else if (lastTags.length > 0) {
        seatObjective?.removeParticipant(player);
        lastTags.forEach(tag => player.removeTag(tag));
    }
}

function chatNumberControl(player, numbers) {
    numbers.forEach(({ index, number }) => {
        if (number > 2147483647) return;
        const chatNumber = `chatNumber:${index}`;
        let objective = world.scoreboard.getObjective(chatNumber);
        if (!objective) {
            objective = world.scoreboard.addObjective(chatNumber);
        }
        objective.setScore(player, number);
        system.runTimeout(() => {
            if (world.scoreboard.getObjective(chatNumber).getParticipants().length == 1) {
                world.scoreboard.removeObjective(objective);
            } else {
                objective.removeParticipant(player);
            }
        }, 1)
    })
}

function chatSelectorsAndNumbers(sender, message) {
    const newMessage = message.slice(0, 50);
    const words = newMessage.split(' ');
    const numbers = [];
    let numCounter = 0;
    const updatedWords = words.map((word) => {
        const number = parseInt(word, 10);
        if (!isNaN(number) && word === number.toString()) {
            numbers.push({ index: numCounter, number: number });
            numCounter++;
            return `<chatNumber>`;
        }
        return word;
    });
    let updatedMessage = updatedWords.join(' ');
    const messageTargets = newMessage.match(/@\w+|@"[^"]+"/g) || [];
    const allPlayers = world.getAllPlayers();
    const realTargets = [];
    messageTargets.forEach((target) => {
        const playerName = target.startsWith('@\"') ? target.slice(2, -1) : target.slice(1);
        const player = allPlayers.find(player => player.name === playerName);
        if (player) {
            realTargets.push({ player });
            const regex = target.startsWith('@\"') ? new RegExp(`@\"${playerName}\"`, 'g') : new RegExp(`@${playerName}`, 'g');
            updatedMessage = updatedMessage.replace(regex, '<chatTarget>');
        }
    });
    if (realTargets.length) {
        let tarCounter = 0;
        system.run(() => {
            realTargets.forEach(({ player }) => {
                player.addTag(`chatTarget(${tarCounter})`);
                player.addTag('chatTarget');
                removeTag(player, 'chatTarget');
                tarCounter++;
            });
        })
    }
    if (numbers.length) {
        system.run(() => {
            chatNumberControl(sender, numbers);
        })
    }
    return updatedMessage;
}
function getNeccesaryItemTags(player) {
    const equipment = player.getComponent('equippable');
    const equipmentSlots = [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand, EquipmentSlot.Mainhand];

    equipmentSlots.forEach(slot => {
        const item = equipment.getEquipment(slot);
        const durabilityComponent = item?.getComponent('durability');
        const itemData = {
            nameTag: item?.nameTag ?? null,
            typeId: item?.typeId?.replace('minecraft:', '') ?? 'air',
            amount: item?.amount ?? 0,
            durability: durabilityComponent?.damage ?? 0,
            maxDurability: durabilityComponent?.maxDurability ?? 0,
            currentDurability: (durabilityComponent?.maxDurability ?? 0) - (durabilityComponent?.damage ?? 0),
        };
        if (itemData.typeId) player.addTag(`equipmentSlot${slot}:${itemData.typeId}`);
        if (itemData.nameTag) player.addTag(`equipmentSlot${slot}NameTag:${itemData.nameTag}`);
        const objectives = [
            { name: `durability${slot}`, value: itemData.durability },
            { name: `maxDurability${slot}`, value: itemData.maxDurability },
            { name: `currentDurability${slot}`, value: itemData.currentDurability },
            { name: `amount${slot}`, value: itemData.amount },
        ];
        objectives.forEach(({ name, value }) => {
            const objective = world.scoreboard.getObjective(name) || world.scoreboard.addObjective(name, name);
            objective.setScore(player, value);
        });
        const playerTags = player.getTags();
        if (playerTags.filter(tag => tag.startsWith(`equipmentSlot${slot}:`)).length > 1) {
            removeTag(player, `equipmentSlot${slot}:`);
        };
        const nameTagTag = playerTags.find(tag => tag.startsWith(`equipmentSlot${slot}NameTag:`));
        if (nameTagTag !== `equipmentSlot${slot}NameTag:${itemData.nameTag || ''}`) {
            if (!itemData.nameTag || nameTagTag) {
                removeTag(player, `equipmentSlot${slot}NameTag:`);
            }
        }
    });
}

function removeTag(player, starts) {
    const tags = player.getTags().filter(tag => tag.startsWith(starts));
    if (!tags.length) return;
    system.runTimeout(() => {
        for (const tag of tags) {
            player.removeTag(tag);
        }
    }, 1);
}

const getScore = (p, o) => world.scoreboard.getObjective(o)?.getScore(p) ?? 0;

const GUI_DYNAMIC_PREFIX = 'guiLayout:';

function sanitizeForTag(text) {
    return String(text).replace(/[^a-zA-Z0-9 _\-.]/g, '').slice(0, 100);
}

function sanitizeGuiName(name) {
    return String(name).replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 50);
}

function resolveGuiTextContent(content, player) {
    if (typeof content !== 'string' || content === '') return content;
    let resolved = content.replace(/\[\s*score\s*[:=]\s*([^\]]+?)\s*\]/gi, (match, objectiveName) => {
        const objective = world.scoreboard.getObjective(objectiveName.trim());
        if (!objective) return '0';
        const score = objective.hasParticipant(player) ? objective.getScore(player) : undefined;
        return typeof score === 'number' ? String(score) : '0';
    });
    resolved = resolved.replace(/\\n/g, '\n');
    return resolved;
}

const KNOWN_PLAYERS_KEY = 'guiKnownPlayers';

function loadKnownPlayers() {
    const raw = world.getDynamicProperty(KNOWN_PLAYERS_KEY);
    if (typeof raw !== 'string') return {};
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch (error) {
        return {};
    }
    if (!parsed || typeof parsed !== 'object') return {};
    const normalized = {};
    for (const key of Object.keys(parsed)) {
        const entry = parsed[key];
        if (typeof entry === 'string') {
            normalized[key] = { name: entry, uuid: null };
        } else if (entry && typeof entry === 'object' && typeof entry.name === 'string') {
            normalized[key] = { name: entry.name, uuid: typeof entry.uuid === 'number' ? entry.uuid : null };
        }
    }
    return normalized;
}

function rememberKnownPlayer(name, uuid) {
    const known = loadKnownPlayers();
    const key = name.toLowerCase();
    const existing = known[key];
    const nextUuid = (uuid === undefined || uuid === null) ? (existing?.uuid ?? null) : uuid;
    if (existing && existing.name === name && existing.uuid === nextUuid) return;
    known[key] = { name: name, uuid: nextUuid };
    world.setDynamicProperty(KNOWN_PLAYERS_KEY, JSON.stringify(known));
}

function getLivePlayerUuid(player) {
    const score = world.scoreboard.getObjective('playerUUID')?.getScore(player);
    return typeof score === 'number' ? score : null;
}

function findKnownPlayerByUuid(uuid) {
    const known = loadKnownPlayers();
    return Object.values(known).find((entry) => entry.uuid === uuid) ?? null;
}

function refreshKnownPlayers(players) {
    players.forEach((p) => rememberKnownPlayer(p.name, getLivePlayerUuid(p)));
}

function guiSliderObjectiveName(guiName, label) {
    return 'guiSlider:<name:' + sanitizeGuiName(guiName) + '><slider:' + sanitizeForTag(label) + '>';
}

function guiToggleTagName(guiName, label) {
    return 'guiToggle:<name:' + sanitizeGuiName(guiName) + '><button:' + sanitizeForTag(label) + '>';
}

function ensureGuiSliderObjectives(name, layout) {
    layout.elements.forEach((el) => {
        if (el.kind !== 'slider') return;
        const objectiveName = guiSliderObjectiveName(name, el.label);
        if (!world.scoreboard.getObjective(objectiveName)) {
            world.scoreboard.addObjective(objectiveName, objectiveName);
        }
    });
}

function saveGuiLayout(name, layout) {
    world.setDynamicProperty(GUI_DYNAMIC_PREFIX + name, JSON.stringify(layout));
}

function loadGuiLayout(name) {
    const raw = world.getDynamicProperty(GUI_DYNAMIC_PREFIX + name);
    if (typeof raw !== 'string') return null;
    try {
        return JSON.parse(raw);
    } catch (error) {
        return null;
    }
}

function elementKey(el) {
    if (el.kind === 'textbox') return el.placeholder;
    if (el.kind === 'text') return el.content;
    return el.label;
}

function parseSaveTarget(value) {
    const sepIndex = value.indexOf(':');
    if (sepIndex === -1) return null;
    const rawKind = value.slice(0, sepIndex).trim().toLowerCase();
    const kind = rawKind === 'button' ? 'toggle' : rawKind;
    const rest = value.slice(sepIndex + 1);
    if (kind === 'slider') {
        const lastColon = rest.lastIndexOf(':');
        if (lastColon === -1) return { kind: kind, key: rest, presetValue: null };
        const maybeValue = rest.slice(lastColon + 1);
        if (maybeValue.trim() === '') {
            return { kind: kind, key: rest.slice(0, lastColon), presetValue: null };
        }
        const num = Number.parseFloat(maybeValue);
        if (Number.isFinite(num)) {
            return { kind: kind, key: rest.slice(0, lastColon), presetValue: num };
        }
        return { kind: kind, key: rest, presetValue: null };
    }
    return { kind: kind, key: rest, presetValue: null };
}

function parseSliderBound(text, fallback) {
    const trimmed = String(text ?? '').trim();
    const scoreMatch = /^\[\s*score\s*[:=]\s*([^\]]+?)\s*\]$/i.exec(trimmed);
    if (scoreMatch) {
        return { type: 'score', objective: scoreMatch[1] };
    }
    const num = Number.parseFloat(trimmed);
    return { type: 'number', value: Number.isFinite(num) ? num : fallback };
}

function resolveSliderBound(bound, player, fallback) {
    if (!bound) return fallback;
    if (bound.type === 'number') return bound.value;
    const objective = world.scoreboard.getObjective(bound.objective);
    const score = objective?.getScore(player);
    return typeof score === 'number' ? score : 0;
}

function extractIndexSuffix(value) {
    const match = /:index=(-?\d+(?:\.\d+)?)\s*$/i.exec(value);
    if (!match) return { rest: value, index: null };
    return { rest: value.slice(0, match.index), index: Number.parseFloat(match[1]) };
}

function parseButtonValue(value) {
    let label = value || 'Button';
    let onOff = null;
    const lastColon = label.lastIndexOf(':');
    if (lastColon !== -1) {
        const suffix = label.slice(lastColon + 1).toLowerCase();
        if (suffix === 'on' || suffix === 'off') {
            onOff = suffix;
            label = label.slice(0, lastColon);
        }
    }
    return { label: label, onOff: onOff };
}

function parseSliderRangeValue(value) {
    let depth = 0;
    let lastTopLevel = -1;
    for (let i = 0; i < value.length; i++) {
        if (value[i] === '[') depth++;
        else if (value[i] === ']') depth--;
        else if (value[i] === ':' && depth === 0) lastTopLevel = i;
    }
    const lastColon = lastTopLevel === -1 ? value.lastIndexOf(':') : lastTopLevel;
    const label = lastColon === -1 ? value : value.slice(0, lastColon);
    const rest = lastColon === -1 ? '' : value.slice(lastColon + 1);
    const dashIndex = (() => {
        let d = 0;
        for (let i = 0; i < rest.length; i++) {
            if (rest[i] === '[') d++;
            else if (rest[i] === ']') d--;
            else if (rest[i] === '-' && d === 0) return i;
        }
        return rest.indexOf('-');
    })();
    const minText = dashIndex === -1 ? rest : rest.slice(0, dashIndex);
    const maxText = dashIndex === -1 ? '' : rest.slice(dashIndex + 1);
    return {
        label: label || 'Slider',
        min: parseSliderBound(minText, 0),
        max: parseSliderBound(maxText, 100)
    };
}

function assignDefaultIndices(elements) {
    elements.forEach((el, i) => {
        if (el.index === null || el.index === undefined) el.index = i;
    });
}

function sortedGuiElements(layout) {
    return [...layout.elements].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

function parseGuiElements(raw, mode) {
    const elements = [];
    const additions = [];
    const deletions = [];
    const saveTargets = [];
    const dontSaveTargets = [];
    let name = null;
    let title = null;
    const regex = /<([^:>=]+)([:=])([^>]*)>/g;
    let match;
    while ((match = regex.exec(raw)) !== null) {
        const type = match[1].trim().toLowerCase();
        const value = match[3];
        if (type === 'name') {
            name = sanitizeGuiName(value);
        } else if (type === 'title') {
            title = value || title;
        } else if (type === 'save' || type === 'dontsave') {
            const target = parseSaveTarget(value);
            if (target) (type === 'save' ? saveTargets : dontSaveTargets).push(target);
        } else if (type === 'button' || type === 'addbutton') {
            const { rest, index } = mode === 'save' ? { rest: value, index: null } : extractIndexSuffix(value);
            const { label, onOff } = parseButtonValue(rest);
            const el = { kind: 'toggle', label: label, onOff: onOff, index: index };
            (type === 'button' ? elements : additions).push(el);
        } else if (type === 'slider' || type === 'addslider') {
            if (mode === 'save') {
                const lastColon = value.lastIndexOf(':');
                const label = lastColon === -1 ? value : value.slice(0, lastColon);
                const rest = lastColon === -1 ? '' : value.slice(lastColon + 1);
                const savedValue = Number.parseFloat(rest);
                elements.push({
                    kind: 'slider',
                    label: label || 'Slider',
                    savedValue: Number.isFinite(savedValue) ? savedValue : 0
                });
            } else {
                const { rest, index } = extractIndexSuffix(value);
                const range = parseSliderRangeValue(rest);
                const el = { kind: 'slider', label: range.label, min: range.min, max: range.max, index: index };
                (type === 'slider' ? elements : additions).push(el);
            }
        } else if (type === 'textbox' || type === 'addtextbox') {
            const { rest, index } = mode === 'save' ? { rest: value, index: null } : extractIndexSuffix(value);
            const el = { kind: 'textbox', placeholder: rest || '', index: index };
            (type === 'textbox' ? elements : additions).push(el);
        } else if (type === 'text' || type === 'addtext') {
            const { rest, index } = mode === 'save' ? { rest: value, index: null } : extractIndexSuffix(value);
            const el = { kind: 'text', content: rest || '', index: index };
            (type === 'text' ? elements : additions).push(el);
        } else if (type === 'deletebutton') {
            deletions.push({ kind: 'toggle', key: value.trim() });
        } else if (type === 'deleteslider') {
            deletions.push({ kind: 'slider', key: value.trim() });
        } else if (type === 'deletetextbox') {
            deletions.push({ kind: 'textbox', key: value.trim() });
        } else if (type === 'deletetext') {
            deletions.push({ kind: 'text', key: value.trim() });
        }
    }
    return { name: name, title: title, elements: elements, additions: additions, deletions: deletions, saveTargets: saveTargets, dontSaveTargets: dontSaveTargets };
}

function handleGuiCreateTag(player, tagBody) {
    const parsed = parseGuiElements(tagBody, 'create');
    if (!parsed.name) {
        return;
    }
    const layout = {
        title: parsed.title || 'Menu',
        elements: parsed.elements.map((el) => Object.assign(
            { value: el.kind === 'toggle' ? false : (el.kind === 'slider' ? resolveSliderBound(el.min, player, 0) : ''), persist: false },
            el
        ))
    };
    assignDefaultIndices(layout.elements);
    layout.elements.forEach((el) => {
        const target = parsed.saveTargets.find((t) => t.kind === el.kind && t.key === elementKey(el));
        if (!target) return;
        el.persist = true;
        if (el.kind === 'slider' && target.presetValue !== null) {
            const liveMin = resolveSliderBound(el.min, player, 0);
            const liveMax = resolveSliderBound(el.max, player, 100);
            el.value = Math.min(liveMax, Math.max(liveMin, target.presetValue));
        }
    });
    saveGuiLayout(parsed.name, layout);
    ensureGuiSliderObjectives(parsed.name, layout);
}

function handleGuiEditTag(player, tagBody) {
    const parsed = parseGuiElements(tagBody, 'edit');
    if (!parsed.name) {
        return;
    }
    const layout = loadGuiLayout(parsed.name);
    if (!layout) {
        return;
    }
    let changed = false;
    if (parsed.title) {
        layout.title = parsed.title;
        changed = true;
    }
    parsed.deletions.forEach((del) => {
        const idx = layout.elements.findIndex((el) => el.kind === del.kind && elementKey(el) === del.key);
        if (idx === -1) return;
        const [removed] = layout.elements.splice(idx, 1);
        deleteElementScoreboardsAndTags(parsed.name, removed);
        changed = true;
    });
    parsed.additions.forEach((add) => {
        const exists = layout.elements.some((el) => el.kind === add.kind && elementKey(el) === elementKey(add));
        if (exists) return;
        const maxIndex = layout.elements.reduce((m, el) => Math.max(m, el.index ?? 0), -1);
        const newEl = Object.assign(
            { value: add.kind === 'toggle' ? (add.onOff === 'on' ? true : false) : (add.kind === 'slider' ? resolveSliderBound(add.min, player, 0) : ''), persist: false },
            add,
            { index: add.index === null || add.index === undefined ? maxIndex + 1 : add.index }
        );
        layout.elements.push(newEl);
        if (newEl.kind === 'slider') {
            const objectiveName = guiSliderObjectiveName(parsed.name, newEl.label);
            if (!world.scoreboard.getObjective(objectiveName)) world.scoreboard.addObjective(objectiveName, objectiveName);
        }
        changed = true;
    });
    parsed.saveTargets.forEach((t) => {
        const target = layout.elements.find((el) => el.kind === t.kind && elementKey(el) === t.key);
        if (!target) return;
        target.persist = true;
        if (target.kind === 'slider' && t.presetValue !== null) {
            const liveMin = resolveSliderBound(target.min, player, 0);
            const liveMax = resolveSliderBound(target.max, player, 100);
            target.value = Math.min(liveMax, Math.max(liveMin, t.presetValue));
        }
        changed = true;
    });
    parsed.dontSaveTargets.forEach((t) => {
        const target = layout.elements.find((el) => el.kind === t.kind && elementKey(el) === t.key);
        if (!target) return;
        target.persist = false;
        changed = true;
    });
    if (changed) {
        saveGuiLayout(parsed.name, layout);
        ensureGuiSliderObjectives(parsed.name, layout);
    }
}

function handleSaveGuiTag(player, tagBody) {
    const parsed = parseGuiElements(tagBody, 'save');
    if (!parsed.name) {
        return;
    }
    const layout = loadGuiLayout(parsed.name);
    if (!layout) {
        return;
    }
    parsed.elements.forEach((incoming) => {
        const target = layout.elements.find((el) => el.kind === incoming.kind && el.label === incoming.label);
        if (!target) return;
        if (incoming.kind === 'toggle') {
            target.value = incoming.onOff === 'off' ? false : true;
        } else if (incoming.kind === 'slider') {
            const liveMin = resolveSliderBound(target.min, player, 0);
            const liveMax = resolveSliderBound(target.max, player, 100);
            target.value = Math.min(liveMax, Math.max(liveMin, incoming.savedValue));
        } else if (incoming.kind === 'textbox') {
            target.value = incoming.placeholder;
        }
    });
    saveGuiLayout(parsed.name, layout);
}

const openGuiForms = new Map();

function showGuiOpenForm(player, name) {
    const layout = loadGuiLayout(name);
    if (!layout) {
        return;
    }
    const elements = sortedGuiElements(layout);
    if (elements.length === 0) return;
    const form = new ModalFormData().title(resolveGuiTextContent(layout.title, player));
    const resolvedBounds = [];
    elements.forEach((el) => {
        if (el.kind === 'toggle') {
            form.toggle(el.label, { defaultValue: !!el.value });
            resolvedBounds.push(null);
        } else if (el.kind === 'slider') {
            const liveMin = resolveSliderBound(el.min, player, 0);
            const liveMax = resolveSliderBound(el.max, player, 100);
            const clampedDefault = Math.min(liveMax, Math.max(liveMin, el.value));
            form.slider(el.label, liveMin, liveMax, { valueStep: 1, defaultValue: clampedDefault });
            resolvedBounds.push({ min: liveMin, max: liveMax });
        } else if (el.kind === 'textbox') {
            form.textField(el.placeholder, el.placeholder, { defaultValue: String(el.value ?? '') });
            resolvedBounds.push(null);
        } else if (el.kind === 'text') {
            form.label(resolveGuiTextContent(el.content, player));
            resolvedBounds.push(null);
        }
    });
    const instanceToken = {};
    openGuiForms.set(player.id, instanceToken);
    let handled = false;
    form.show(player).then((response) => {
        if (handled) return;
        if (openGuiForms.get(player.id) !== instanceToken) return;
        handled = true;
        openGuiForms.delete(player.id);
        if (!player.isValid) return;
        if (response.canceled) {
            player.addTag('guiCreateCanceled');
            removeTag(player, 'guiCreateCanceled');
            return;
        }
        let shouldSave = false;
        let responseIndex = 0;
        elements.forEach((el) => {
            const myIndex = responseIndex++;
            if (el.kind === 'text') return;
            const value = response.formValues[myIndex];
            if (el.kind === 'toggle') {
                if (el.persist) { el.value = !!value; shouldSave = true; }
                const toggleTag = guiToggleTagName(name, el.label);
                if (value) {
                    player.addTag(toggleTag);
                } else {
                    player.removeTag(toggleTag);
                }
            } else if (el.kind === 'slider') {
                const bounds = resolvedBounds[myIndex];
                const clampedValue = bounds ? Math.min(bounds.max, Math.max(bounds.min, value)) : value;
                if (el.persist) { el.value = clampedValue; shouldSave = true; }
                setScore(player, guiSliderObjectiveName(name, el.label), Math.round(clampedValue));
            } else if (el.kind === 'textbox') {
                if (el.persist) { el.value = value; shouldSave = true; }
                const guiPart = sanitizeForTag(name);
                const placeholderPart = sanitizeForTag(el.placeholder);
                const plainDetectionTag = 'guiCreateText:' + guiPart + ':' + placeholderPart;
                const textTagPrefix = plainDetectionTag + ':';
                removeTag(player, textTagPrefix);
                if (!player.hasTag(plainDetectionTag)) player.addTag(plainDetectionTag);
                player.addTag(textTagPrefix + sanitizeForTag(value));
            }
        });
        if (shouldSave) saveGuiLayout(name, layout);
        player.addTag('guiCreateSubmitted');
        removeTag(player, 'guiCreateSubmitted');
    }).catch(() => {
        if (openGuiForms.get(player.id) === instanceToken) openGuiForms.delete(player.id);
    });
}

function extractGuiName(raw) {
    const match = /<name[:=]([^>]*)>/i.exec(raw);
    return sanitizeGuiName(match ? match[1] : raw);
}

function extractPlayerlistKeyword(raw) {
    const onlineMatch = /<playerlistonline:keyword(!me)?:([^>]*)>/i.exec(raw);
    if (onlineMatch) return { placeholder: onlineMatch[2], onlineOnly: true, excludeSelf: !!onlineMatch[1] };
    const anyMatch = /<playerlist:keyword(!me)?:([^>]*)>/i.exec(raw);
    if (anyMatch) return { placeholder: anyMatch[2], onlineOnly: false, excludeSelf: !!anyMatch[1] };
    return null;
}

function resolvePlayerlistKeywordValue(player, placeholder) {
    const sanitizedPlaceholder = sanitizeForTag(placeholder);
    const tag = player.getTags().find((t) => {
        if (!t.startsWith('guiCreateText:')) return false;
        const rest = t.slice('guiCreateText:'.length);
        const firstColon = rest.indexOf(':');
        if (firstColon === -1) return false;
        const afterGui = rest.slice(firstColon + 1);
        return afterGui.startsWith(sanitizedPlaceholder + ':');
    });
    if (!tag) return null;
    const rest = tag.slice('guiCreateText:'.length);
    const firstColon = rest.indexOf(':');
    const afterGui = rest.slice(firstColon + 1);
    return afterGui.slice(sanitizedPlaceholder.length + 1);
}

function showPlayerlistForm(player, placeholder, onlineOnly, excludeSelf) {
    const keyword = resolvePlayerlistKeywordValue(player, placeholder);
    if (keyword === null || keyword === '') {
        return;
    }
    const keywordLower = keyword.toLowerCase();
    let candidates;
    if (onlineOnly) {
        candidates = world.getPlayers().map((p) => ({ name: p.name, uuid: getLivePlayerUuid(p) }));
    } else {
        candidates = Object.values(loadKnownPlayers()).map((entry) => ({ name: entry.name, uuid: entry.uuid ?? null }));
    }
    if (excludeSelf) {
        const selfUuid = getLivePlayerUuid(player);
        candidates = candidates.filter((c) => c.uuid === null || c.uuid !== selfUuid);
    }
    const matches = candidates.filter((c) => c.name.toLowerCase().includes(keywordLower) && c.uuid !== null);
    if (matches.length === 0) {
        return;
    }
    const form = new ActionFormData().title('Players matching "' + keyword + '"');
    matches.forEach((c) => form.button(c.name));
    const instanceToken = {};
    openGuiForms.set(player.id, instanceToken);
    let handled = false;
    form.show(player).then((response) => {
        if (handled) return;
        if (openGuiForms.get(player.id) !== instanceToken) return;
        handled = true;
        openGuiForms.delete(player.id);
        if (!player.isValid) return;
        if (response.canceled || response.selection === undefined) return;
        const picked = matches[response.selection];
        if (!picked) return;
        removeTag(player, 'gui:playerlist:');
        player.addTag('gui:playerlist:' + picked.uuid);
        player.addTag('gui:playerlist');
    }).catch(() => {
        if (openGuiForms.get(player.id) === instanceToken) openGuiForms.delete(player.id);
    });
}

function clearPlayerGuiTags(player) {
    const prefixes = ['guiToggle:', 'guiCreateText:', 'guiCreateSubmitted', 'guiCreateCanceled'];
    const tags = player.getTags().filter((tag) => prefixes.some((prefix) => tag.startsWith(prefix)));
    if (tags.length) {
        system.runTimeout(() => {
            tags.forEach((tag) => player.removeTag(tag));
        }, 1);
    }
}

function deleteElementScoreboardsAndTags(name, el) {
    if (el.kind === 'slider') {
        consumeGuiObjective(guiSliderObjectiveName(name, el.label));
    } else if (el.kind === 'toggle') {
        const toggleTag = guiToggleTagName(name, el.label);
        world.getPlayers().forEach((p) => {
            if (p.getTags().includes(toggleTag)) p.removeTag(toggleTag);
        });
    }
}

function deleteGuiScoreboardsAndTags(name, layout) {
    layout.elements.forEach((el) => deleteElementScoreboardsAndTags(name, el));
}

function handleGuiDestroy(player, name) {
    if (!name) {
        return;
    }
    const layout = loadGuiLayout(name);
    if (!layout) {
        return;
    }
    deleteGuiScoreboardsAndTags(name, layout);
    world.setDynamicProperty(GUI_DYNAMIC_PREFIX + name, undefined);
}

function handleGuiDestroyAll(player) {
    const ids = world.getDynamicPropertyIds().filter((id) => id.startsWith(GUI_DYNAMIC_PREFIX));
    ids.forEach((id) => {
        const name = id.slice(GUI_DYNAMIC_PREFIX.length);
        const layout = loadGuiLayout(name);
        if (layout) deleteGuiScoreboardsAndTags(name, layout);
        world.setDynamicProperty(id, undefined);
    });
    clearPlayerGuiTags(player);
}

function handleGuiList(player) {
    const ids = world.getDynamicPropertyIds().filter((id) => id.startsWith(GUI_DYNAMIC_PREFIX));
    if (ids.length === 0) {
        player.sendMessage('§eguiList: no GUIs have been created yet');
        return;
    }
    player.sendMessage('§a--- Saved GUIs (' + ids.length + ') ---');
    ids.forEach((id) => {
        const name = id.slice(GUI_DYNAMIC_PREFIX.length);
        const layout = loadGuiLayout(name);
        if (!layout) return;
        const counts = { toggle: 0, slider: 0, textbox: 0, text: 0 };
        layout.elements.forEach((el) => { if (counts[el.kind] !== undefined) counts[el.kind]++; });
        const summary = counts.toggle + ' button(s), ' + counts.slider + ' slider(s), ' + counts.textbox + ' textbox(es), ' + counts.text + ' text line(s)';
        player.sendMessage('§f- ' + name + ' (title: "' + layout.title + '") §7(' + summary + ')');
    });
}

function consumeGuiObjective(id) {
    const objective = world.scoreboard.getObjective(id);
    if (!objective) return false;
    try {
        world.scoreboard.removeObjective(objective);
    } catch (error) {
    }
    return true;
}

system.afterEvents.scriptEventReceive.subscribe((ev) => {
    if (!ev.id.startsWith('gui:')) return;
    const player = ev.sourceEntity;
    if (!player || player.typeId !== 'minecraft:player') return;
    const action = ev.id.slice('gui:'.length).toLowerCase();
    const body = ev.message ?? '';

    if (action === 'create') {
        system.run(() => handleGuiCreateTag(player, body));
    } else if (action === 'edit') {
        system.run(() => handleGuiEditTag(player, body));
    } else if (action === 'save') {
        system.run(() => handleSaveGuiTag(player, body));
    } else if (action === 'destroy') {
        const trimmed = body.trim();
        system.run(() => {
            if (trimmed.toLowerCase() === 'all') {
                handleGuiDestroyAll(player);
            } else {
                handleGuiDestroy(player, extractGuiName(trimmed));
            }
        });
    } else if (action === 'open') {
        const trimmedBody = body.trim();
        const playerlistInfo = extractPlayerlistKeyword(trimmedBody);
        if (playerlistInfo !== null) {
            system.run(() => showPlayerlistForm(player, playerlistInfo.placeholder, playerlistInfo.onlineOnly, playerlistInfo.excludeSelf));
        } else {
            const name = extractGuiName(trimmedBody);
            system.run(() => showGuiOpenForm(player, name));
        }
    } else if (action === 'list') {
        system.run(() => handleGuiList(player));
    }
}, { namespaces: ['gui'] });

const PLAYERLIST_TARGET_TOKEN = '<gui:playerlist>';
const SCOREBOARD_QUEUE_KEY = 'scoreboardQueue';

function resolvePlayerlistPickedTarget(player) {
    const tag = player.getTags().find((t) => t.startsWith('gui:playerlist:'));
    if (!tag) return null;
    const uuid = Number.parseInt(tag.slice('gui:playerlist:'.length), 10);
    if (!Number.isFinite(uuid)) return null;
    const entry = findKnownPlayerByUuid(uuid);
    return { uuid: uuid, name: entry?.name ?? null };
}

function loadScoreboardQueue() {
    const raw = world.getDynamicProperty(SCOREBOARD_QUEUE_KEY);
    if (typeof raw !== 'string') return {};
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (error) {
        return {};
    }
}

function saveScoreboardQueue(queue) {
    world.setDynamicProperty(SCOREBOARD_QUEUE_KEY, JSON.stringify(queue));
}

function queueScoreboardChange(targetUuid, objectiveName, action, amount) {
    const queue = loadScoreboardQueue();
    const key = String(targetUuid);
    if (!queue[key]) queue[key] = [];
    queue[key].push({ objective: objectiveName, action: action, amount: amount });
    saveScoreboardQueue(queue);
}

function flushQueuedScoreboardChanges(player) {
    const uuid = getLivePlayerUuid(player);
    if (uuid === null) return;
    const queue = loadScoreboardQueue();
    const key = String(uuid);
    const pending = queue[key];
    if (!pending || pending.length === 0) return;
    pending.forEach((change) => {
        let objective = world.scoreboard.getObjective(change.objective);
        if (!objective) {
            objective = world.scoreboard.addObjective(change.objective, change.objective);
        }
        if (change.action === 'set') {
            objective.setScore(player, change.amount);
        } else {
            const current = objective.hasParticipant(player) ? objective.getScore(player) ?? 0 : 0;
            objective.setScore(player, current + change.amount);
        }
    });
    delete queue[key];
    saveScoreboardQueue(queue);
}

function handleScoreboardTag(player, action, body) {
    const trimmed = (body ?? '').trim();
    if (!trimmed.startsWith(PLAYERLIST_TARGET_TOKEN)) {
        return;
    }
    const rest = trimmed.slice(PLAYERLIST_TARGET_TOKEN.length).trim();
    const parts = rest.split(/\s+/).filter(Boolean);
    if (parts.length < 2) {
        return;
    }
    const objectiveName = parts[0];
    const amount = Number.parseInt(parts[1], 10);
    if (!Number.isFinite(amount)) {
        return;
    }
    const picked = resolvePlayerlistPickedTarget(player);
    if (!picked) {
        return;
    }

    const onlineTarget = world.getAllPlayers().find((p) => getLivePlayerUuid(p) === picked.uuid);

    if (onlineTarget) {
        let objective = world.scoreboard.getObjective(objectiveName);
        if (!objective) {
            objective = world.scoreboard.addObjective(objectiveName, objectiveName);
        }
        if (action === 'set') {
            objective.setScore(onlineTarget, amount);
        } else {
            const current = objective.hasParticipant(onlineTarget) ? objective.getScore(onlineTarget) ?? 0 : 0;
            const next = action === 'remove' ? current - amount : current + amount;
            objective.setScore(onlineTarget, next);
        }
        return;
    }

    const queuedAction = action === 'remove' ? 'add' : action;
    const queuedAmount = action === 'remove' ? -amount : amount;
    queueScoreboardChange(picked.uuid, objectiveName, queuedAction, queuedAmount);
}

system.afterEvents.scriptEventReceive.subscribe((ev) => {
    if (!ev.id.startsWith('scoreboard:')) return;
    const player = ev.sourceEntity;
    if (!player || player.typeId !== 'minecraft:player') return;
    const action = ev.id.slice('scoreboard:'.length).toLowerCase();
    if (action !== 'add' && action !== 'set' && action !== 'remove') return;
    system.run(() => handleScoreboardTag(player, action, ev.message));
}, { namespaces: ['scoreboard'] });

const TEAM_DYNAMIC_PREFIX = 'bcdTeam:';
const TEAM_TAG_PREFIX = 'team:';

function sanitizeTeamName(name) {
    return String(name).replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 40);
}

function loadTeam(teamName) {
    const raw = world.getDynamicProperty(TEAM_DYNAMIC_PREFIX + teamName);
    if (typeof raw !== 'string') return null;
    try {
        return JSON.parse(raw);
    } catch (error) {
        return null;
    }
}

function saveTeam(teamName, team) {
    world.setDynamicProperty(TEAM_DYNAMIC_PREFIX + teamName, JSON.stringify(team));
}

function deleteTeam(teamName) {
    world.setDynamicProperty(TEAM_DYNAMIC_PREFIX + teamName, undefined);
}

function listAllTeamNames() {
    return world.getDynamicPropertyIds()
        .filter((id) => id.startsWith(TEAM_DYNAMIC_PREFIX))
        .map((id) => id.slice(TEAM_DYNAMIC_PREFIX.length));
}

// TEAM_LIST_OBJECTIVE is a live scoreboard objective (not a dynamic property)
// that always mirrors the current set of teams and their member counts, and
// can be displayed on the sidebar with:
//   /scoreboard objectives setdisplay sidebar bcdTeamList
// This updates immediately whenever a team is added, removed, emptied,
// joined, or left - no reload needed.
const TEAM_LIST_OBJECTIVE = 'bcdTeamList';

function ensureTeamListObjective() {
    let objective = world.scoreboard.getObjective(TEAM_LIST_OBJECTIVE);
    if (!objective) {
        objective = world.scoreboard.addObjective(TEAM_LIST_OBJECTIVE, TEAM_LIST_OBJECTIVE);
    }
    return objective;
}

// Rebuilds the scoreboard so it has exactly one fake-player line per team,
// named after the team's display name, with the member count as the score.
function refreshTeamListScoreboard() {
    const objective = ensureTeamListObjective();
    const names = listAllTeamNames();
    const currentEntries = objective.getParticipants();
    // Wipe old entries first so removed/renamed teams don't linger.
    currentEntries.forEach((entry) => {
        objective.removeParticipant(entry);
    });
    names.forEach((teamName) => {
        const team = loadTeam(teamName);
        if (!team) return;
        const label = team.displayName || teamName;
        objective.setScore(label, team.members.length);
    });
}

function teamTagFor(teamName) {
    return TEAM_TAG_PREFIX + teamName;
}

function getPlayerTeamName(player) {
    const tag = player.getTags().find((t) => t.startsWith(TEAM_TAG_PREFIX));
    return tag ? tag.slice(TEAM_TAG_PREFIX.length) : null;
}

function removePlayerFromTheirTeam(player) {
    const currentTeamName = getPlayerTeamName(player);
    if (!currentTeamName) return null;
    player.removeTag(teamTagFor(currentTeamName));
    const team = loadTeam(currentTeamName);
    if (team) {
        team.members = team.members.filter((m) => m !== player.name);
        saveTeam(currentTeamName, team);
    }
    return currentTeamName;
}

function resolveOfflineOrOnlinePlayerByName(name) {
    return world.getAllPlayers().find((p) => p.name === name) ?? null;
}

function sendToPlayer(player, message) {
    if (player && player.typeId === 'minecraft:player' && player.isValid) {
        player.sendMessage(message);
    }
}

// NOTE ON THE TEAM-NAME ARGUMENT (no dropdown):
// system.beforeEvents.startup runs under "early execution" privileges, and
// under early execution NO world-state read is allowed - not
// world.getDynamicPropertyIds(), not world.getDynamicProperty(), nothing.
// Since registerEnum() can only ever be called from inside this startup
// callback, and this callback can never legally read saved team data, there
// is no way to offer a real dropdown of team names for /bcd:team - not on
// this load, not from a cache, not ever, until Mojang adds a way to update an
// already-registered enum's values after startup (they currently don't).
// Because of that, teamName/target arguments below are plain String
// parameters, NOT Enum. This is required: an Enum parameter only accepts
// values from its registered list, so typing any real team name would fail
// to parse and the command would appear broken/missing. A String parameter
// has no autocomplete dropdown, but it accepts any team name you type.
// For an autofill-style team list that DOES update live, see
// refreshTeamListScoreboard() below and its sidebar note.
function registerTeamCommand(registry) {
    const teamEnum = {
        name: 'bcd:teamSubcommand',
        values: ['list', 'add', 'create', 'remove', 'empty', 'join', 'leave', 'modify']
    };
    registry.registerEnum(teamEnum.name, teamEnum.values);

    registry.registerCommand(
        {
            name: 'bcd:team',
            description: 'Manage teams (list/add/create/remove/empty/join/leave/modify).',
            permissionLevel: CommandPermissionLevel.Any,
            mandatoryParameters: [
                { type: CustomCommandParamType.Enum, name: 'bcd:teamSubcommand' }
            ],
            optionalParameters: [
                { type: CustomCommandParamType.String, name: 'arg1' },
                { type: CustomCommandParamType.PlayerSelector, name: 'targets' },
                { type: CustomCommandParamType.String, name: 'arg3' }
            ]
        },
        (origin, subcommand, arg1, targets, arg3) => {
            const sourceEntity = origin.sourceEntity;
            system.run(() => runTeamCommand(sourceEntity, subcommand, arg1, targets, arg3));
            return { status: CustomCommandStatus.Success };
        }
    );
}

// Call this any time teams change (add/remove/empty/join/leave) to keep the
// live sidebar-friendly scoreboard in sync. Safe any time after
// world.afterEvents.worldLoad has fired (i.e. never during early execution).
function syncTeamNamesCache() {
    refreshTeamListScoreboard();
}

function runTeamJoinForPlayer(sourceEntity, teamName, targetPlayer) {
    const sanitizedTeamName = sanitizeTeamName(teamName);
    const team = loadTeam(sanitizedTeamName);
    if (!team) {
        sendToPlayer(sourceEntity, '§cNo team named "' + sanitizedTeamName + '" exists.');
        return;
    }
    if (!targetPlayer || !targetPlayer.isValid) {
        sendToPlayer(sourceEntity, '§cThat player is not online.');
        return;
    }
    const previousTeamName = removePlayerFromTheirTeam(targetPlayer);
    targetPlayer.addTag(teamTagFor(sanitizedTeamName));
    if (!team.members.includes(targetPlayer.name)) team.members.push(targetPlayer.name);
    saveTeam(sanitizedTeamName, team);
    syncTeamNamesCache();
    sendToPlayer(sourceEntity, '§aAdded ' + targetPlayer.name + ' to team "' + sanitizedTeamName + '"' + (previousTeamName ? ' (left "' + previousTeamName + '")' : '') + '.');
}

function runTeamLeaveForPlayer(sourceEntity, targetPlayer) {
    if (!targetPlayer || !targetPlayer.isValid) {
        sendToPlayer(sourceEntity, '§cThat player is not online.');
        return;
    }
    const previousTeamName = removePlayerFromTheirTeam(targetPlayer);
    if (!previousTeamName) {
        sendToPlayer(sourceEntity, '§e' + targetPlayer.name + ' is not on a team.');
        return;
    }
    syncTeamNamesCache();
    sendToPlayer(sourceEntity, '§a' + targetPlayer.name + ' left team "' + previousTeamName + '".');
}

// subcommand: list/add/create/remove/empty/join/leave/modify
// arg1: teamName (or nothing for list-all / leave-self)
// targets: optional PlayerSelector - used by join/leave to pick who joins/leaves.
//          If omitted, join/leave defaults to the command sender.
// arg3: extra text arg - displayName for add/create, or the new value for modify
function runTeamCommand(sourceEntity, subcommand, arg1, targets, arg3) {
    const sub = String(subcommand).toLowerCase();

    if (sub === 'list') {
        if (arg1) {
            const teamName = sanitizeTeamName(arg1);
            const team = loadTeam(teamName);
            if (!team) {
                sendToPlayer(sourceEntity, '§cNo team named "' + teamName + '" exists.');
                return;
            }
            const memberList = team.members.length ? team.members.join(', ') : '(no members)';
            sendToPlayer(sourceEntity, '§aTeam "' + teamName + '" (' + team.displayName + '): §f' + memberList);
            return;
        }
        const names = listAllTeamNames();
        if (names.length === 0) {
            sendToPlayer(sourceEntity, '§eThere are no teams.');
            return;
        }
        sendToPlayer(sourceEntity, '§a--- Teams (' + names.length + ') ---');
        names.forEach((teamName) => {
            const team = loadTeam(teamName);
            if (!team) return;
            sendToPlayer(sourceEntity, '§f- ' + teamName + ' (' + team.displayName + '): §7' + team.members.length + ' member(s)');
        });
        return;
    }

    if (sub === 'add' || sub === 'create') {
        if (!arg1) {
            sendToPlayer(sourceEntity, '§cUsage: /bcd:team ' + sub + ' <teamName> [displayName]');
            return;
        }
        const teamName = sanitizeTeamName(arg1);
        if (loadTeam(teamName)) {
            sendToPlayer(sourceEntity, '§cA team named "' + teamName + '" already exists.');
            return;
        }
        const team = { displayName: arg3 || teamName, members: [] };
        saveTeam(teamName, team);
        syncTeamNamesCache();
        sendToPlayer(sourceEntity, '§aCreated team "' + teamName + '". §7(You can /bcd:team join ' + teamName + ' right away.)');
        return;
    }

    if (sub === 'remove') {
        if (!arg1) {
            sendToPlayer(sourceEntity, '§cUsage: /bcd:team remove <teamName>');
            return;
        }
        const teamName = sanitizeTeamName(arg1);
        const team = loadTeam(teamName);
        if (!team) {
            sendToPlayer(sourceEntity, '§cNo team named "' + teamName + '" exists.');
            return;
        }
        const tag = teamTagFor(teamName);
        world.getAllPlayers().forEach((p) => {
            if (p.hasTag(tag)) p.removeTag(tag);
        });
        deleteTeam(teamName);
        syncTeamNamesCache();
        sendToPlayer(sourceEntity, '§aRemoved team "' + teamName + '".');
        return;
    }

    if (sub === 'empty') {
        if (!arg1) {
            sendToPlayer(sourceEntity, '§cUsage: /bcd:team empty <teamName>');
            return;
        }
        const teamName = sanitizeTeamName(arg1);
        const team = loadTeam(teamName);
        if (!team) {
            sendToPlayer(sourceEntity, '§cNo team named "' + teamName + '" exists.');
            return;
        }
        const tag = teamTagFor(teamName);
        world.getAllPlayers().forEach((p) => {
            if (p.hasTag(tag)) p.removeTag(tag);
        });
        team.members = [];
        saveTeam(teamName, team);
        syncTeamNamesCache();
        sendToPlayer(sourceEntity, '§aRemoved all members from team "' + teamName + '".');
        return;
    }

    if (sub === 'join') {
        if (!arg1) {
            sendToPlayer(sourceEntity, '§cUsage: /bcd:team join <teamName> [target selector]');
            return;
        }
        if (targets && targets.length > 0) {
            targets.forEach((targetPlayer) => runTeamJoinForPlayer(sourceEntity, arg1, targetPlayer));
            return;
        }
        if (sourceEntity?.typeId !== 'minecraft:player') {
            sendToPlayer(sourceEntity, '§cNo target specified and command was not run by a player.');
            return;
        }
        runTeamJoinForPlayer(sourceEntity, arg1, sourceEntity);
        return;
    }

    if (sub === 'leave') {
        if (targets && targets.length > 0) {
            targets.forEach((targetPlayer) => runTeamLeaveForPlayer(sourceEntity, targetPlayer));
            return;
        }
        if (sourceEntity?.typeId !== 'minecraft:player') {
            sendToPlayer(sourceEntity, '§cNo target specified and command was not run by a player.');
            return;
        }
        runTeamLeaveForPlayer(sourceEntity, sourceEntity);
        return;
    }

    if (sub === 'modify') {
        if (!arg1 || arg3 === undefined) {
            sendToPlayer(sourceEntity, '§cUsage: /bcd:team modify <teamName> [target=displayName] <value>');
            return;
        }
        const teamName = sanitizeTeamName(arg1);
        const team = loadTeam(teamName);
        if (!team) {
            sendToPlayer(sourceEntity, '§cNo team named "' + teamName + '" exists.');
            return;
        }
        team.displayName = arg3;
        saveTeam(teamName, team);
        syncTeamNamesCache();
        sendToPlayer(sourceEntity, '§aSet display name of team "' + teamName + '" to "' + arg3 + '".');
        return;
    }

    sendToPlayer(sourceEntity, '§cUnknown subcommand.');
}

function registerHelpCommand(registry) {
    registry.registerCommand(
        {
            name: 'bcd:help',
            description: 'Lists every custom command registered by this behavior pack.',
            permissionLevel: CommandPermissionLevel.Any,
            mandatoryParameters: [],
            optionalParameters: []
        },
        (origin) => {
            const sourceEntity = origin.sourceEntity;
            system.run(() => {
                sendToPlayer(sourceEntity, '§a--- Custom commands ---');
                registeredCustomCommands.forEach((entry) => {
                    sendToPlayer(sourceEntity, '§f/' + entry.name + ' §7- ' + entry.description);
                });
            });
            return { status: CustomCommandStatus.Success };
        }
    );
}

const registeredCustomCommands = [
    { name: 'bcd:team', description: 'Manage teams: /bcd:team <list|add|create|remove|empty|join|leave|modify> [teamName] [target] [displayName]. e.g. /bcd:team create red, /bcd:team join red @s' },
    { name: 'bcd:help', description: 'Lists every custom command registered by this behavior pack.' }
];

// To see a LIVE, always-up-to-date list of teams and member counts (the
// "autofill on the left" you asked about), run this once in-game:
//   /scoreboard objectives setdisplay sidebar bcdTeamList
// It updates immediately on add/remove/empty/join/leave/modify - no reload
// needed, unlike a command-argument dropdown would be.

system.beforeEvents.startup.subscribe((ev) => {
    const registry = ev.customCommandRegistry;
    registerTeamCommand(registry);
    registerHelpCommand(registry);
});

// Once the world has actually loaded (safe to touch world state), rebuild the
// live team-list scoreboard so it's correct even if it's the very first load,
// or teams were changed by some other means (e.g. another script/addon).
world.afterEvents.worldLoad.subscribe(() => {
    refreshTeamListScoreboard();
});

function applyTagIfTrue(player, propertyName) {
    if (player[propertyName]) {
        player.addTag(propertyName);
    } else {
        player.removeTag(propertyName);
    }
};
function setDimensionTag(player, actualDimension) {
    const dimensionTags = player.getTags().filter(tag => tag.startsWith('dimension:'));
    for (const tag of dimensionTags) {
        if (tag.split(':')[1] !== actualDimension) {
            player.removeTag(tag);
        }
    }
    player.addTag('dimension:' + actualDimension);
}

function getBlockFromViewDirection(player, blockView, location) {
    const viewTags = player.getTags().filter(tag => tag.startsWith('blockFromViewDirection:'));
    for (const tag of viewTags) {
        if (tag.split(':')[1] !== blockView) {
            player.removeTag(tag);
        }
    }
    player.addTag('blockFromViewDirection:' + blockView);
    const viewX = world.scoreboard.getObjective('viewX');
    const viewY = world.scoreboard.getObjective('viewY');
    const viewZ = world.scoreboard.getObjective('viewZ');
    if (location) {
        viewX.setScore(player, location.x);
        viewY.setScore(player, location.y);
        viewZ.setScore(player, location.z);
    } else {
        viewX.removeParticipant(player);
        viewY.removeParticipant(player);
        viewZ.removeParticipant(player);
    }
};

function updateObjectiveScore(objective, objectiveName, player, scoreValue) {
    let obj = objective.getObjective(objectiveName);
    if (!obj) {
        objective.addObjective(objectiveName);
        obj = objective.getObjective(objectiveName);
    }
    obj.setScore(player, scoreValue);
};

function effectControl(players) {
    const objective = world.scoreboard;
    players.forEach(player => {
        const currentEffects = player.getEffects();
        const currentEffectTypes = currentEffects.map(effect => effect.typeId);
        const currentEffectTags = player.getTags().filter(tag => tag.startsWith('hasEffect:'));
        currentEffectTags.forEach(tag => {
            const effectType = tag.split(':')[1];
            if (!currentEffectTypes.includes(effectType)) {
                player.removeTag(tag);
            }
        });
        if (currentEffects.length === 0 && player.hasTag('hasEffect')) {
            player.removeTag('hasEffect');
        }
        if (currentEffects.length > 0) {
            player.addTag('hasEffect');
            currentEffects.forEach(effect => {
                const effectType = effect.typeId;
                player.addTag(`hasEffect:${effectType}`);
                updateObjectiveScore(objective, `${effectType}:duration`, player, effect.duration == -1 ? effect.duration : effect.duration / 20);
                updateObjectiveScore(objective, `${effectType}:amplifier`, player, effect.amplifier);
            });
        }
    });
    const objectives = objective.getObjectives().filter(obj => obj.id.includes(':duration') || obj.id.includes(':amplifier'));
    objectives.forEach(object => {
        const playersWithEffect = players.some(player => {
            const effects = player.getEffects();
            return effects.some(effect => object.id === `${effect.typeId}:duration` || object.id === `${effect.typeId}:amplifier`);
        });

        if (!playersWithEffect) {
            objective.removeObjective(object);
        }
    });
};

function enchantmentControl(players) {
    const objective = world.scoreboard;
    players.forEach(player => {
        const selectedItem = player.getComponent('inventory')?.container?.getItem(player.selectedSlotIndex);
        const enchantments = selectedItem?.getComponent('enchantable')?.getEnchantments() || [];
        const currentEnchantTags = player.getTags().filter(tag => tag.startsWith('hasEnchantment:'));
        currentEnchantTags.forEach(tag => {
            const enchantmentType = tag.split(':')[1];
            const hasEnchantment = enchantments.some(enchant => enchant.type.id === enchantmentType);
            if (!hasEnchantment) {
                player.removeTag(tag);
            }
        });
        if (enchantments.length === 0 && player.hasTag('hasEnchantment')) {
            player.removeTag('hasEnchantment');
        }
        if (enchantments.length > 0) {
            player.addTag('hasEnchantment');
            enchantments.forEach(enchant => {
                const enchantmentType = enchant.type.id;
                const enchantmentLevel = enchant.level;
                player.addTag(`hasEnchantment:${enchantmentType}`);
                updateObjectiveScore(objective, `${enchantmentType}:level`, player, enchantmentLevel);
            });
        }
    });
    const objectives = objective.getObjectives().filter(obj => obj.id.includes(':level'));
    objectives.forEach(object => {
        const playersWithEnchantment = players.some(player => {
            const selectedItem = player.getComponent('inventory')?.container?.getItem(player.selectedSlotIndex);
            const enchantments = selectedItem?.getComponent('enchantable')?.getEnchantments() || [];
            return enchantments.some(enchant => object.id === `${enchant.type.id}:level`);
        });

        if (!playersWithEnchantment) {
            objective.removeObjective(object);
        }
    });
};
function getEntitiesFromViewDirection(player) {
    const entitiesInView = player.getEntitiesFromViewDirection({ maxDistance: 20 });
    const entityTags = player.getTags().filter(tag => tag.startsWith('entityFromViewDirection:'));
    const entityNameTags = player.getTags().filter(tag => tag.startsWith('entityFromViewDirectionNameTag:'));
    for (const tag of entityTags) {
        const entityId = tag.split(':')[1];
        if (!entitiesInView.some(ent => ent.entity.typeId == entityId)) {
            player.removeTag(tag);
        }
    }
    for (const tag of entityNameTags) {
        const entityName = tag.split(':')[1];
        if (!entitiesInView.some(ent => ent.entity?.nameTag == entityName)) {
            player.removeTag(tag);
        }
    }
    for (const entityInView of entitiesInView) {
        const entity = entityInView.entity;
        if (!entityTags.includes('entityFromViewDirection:' + entity.typeId.replace('minecraft:', ''))) {
            player.addTag('entityFromViewDirection:' + entity.typeId.replace('minecraft:', ''));
        }
        if (entity?.nameTag && !entityNameTags.includes('entityFromViewDirectionNameTag:' + entity?.nameTag)) {
            player.addTag('entityFromViewDirectionNameTag:' + entity.nameTag);
        }
    }
};

world.afterEvents.entityHitEntity.subscribe(ev => {
    ev.damagingEntity.addTag('damagingEntity');
    ev.damagingEntity.addTag('damagingEntity:' + ev.hitEntity.typeId.replace('minecraft:', ''));
    ev.hitEntity.addTag('hitEntity');
    ev.hitEntity.addTag('hitEntity:' + ev.damagingEntity.typeId.replace('minecraft:', ''));
    removeTag(ev.damagingEntity, 'damagingEntity');
    removeTag(ev.hitEntity, 'hitEntity');
    const knockbackObjectives = ['knockbackX', 'knockbackY'];
    const [rawX, rawY] = knockbackObjectives.map(knockbackObjective => {
        const oj = world.scoreboard.getObjective(knockbackObjective);
        try {
            const score = oj?.getScore(ev.damagingEntity);
            return typeof score === 'number' ? score : null;
        } catch (error) {
            return null;
        }
    });
    if (rawX !== null || rawY !== null) {
        const x = rawX ?? 0;
        const y = rawY ?? 0;
        const { x: xView, z: zView } = ev.damagingEntity.getViewDirection();
        ev.hitEntity.applyKnockback({ x: xView * x, z: zView * x }, y / 10);
    }
});
world.afterEvents.entityHurt.subscribe(ev => {
    if (ev.hurtEntity.typeId == 'bcd:ent') return;
    ev.hurtEntity.addTag('hurtEntity');
    ev.hurtEntity.addTag('hurtEntity:' + ev.damageSource.cause);
    removeTag(ev.hurtEntity, 'hurtEntity');
    const receivedDamage = world.scoreboard.getObjective('damageTaken');
    receivedDamage.setScore(ev.hurtEntity, ev.damage);
    system.runTimeout(() => {
        receivedDamage.removeParticipant(ev.hurtEntity);
    }, 1)
    const ent = ev.damageSource.damagingEntity;
    if (!ent?.isValid) return;
    const damageScore = world.scoreboard.getObjective('damageDealt');

    damageScore.setScore(ent, ev.damage);
    system.runTimeout(() => {
        damageScore.removeParticipant(ent);
    }, 1)
});
world.afterEvents.entityDie.subscribe(ev => {
    if (ev?.damageSource?.damagingEntity) {
        ev?.damageSource?.damagingEntity?.addTag('murderEntity');
        system.runTimeout(() => {
            ev.damageSource.damagingEntity.removeTag('murderEntity');
        }, 1)
    }
    if (ev.deadEntity.typeId !== 'minecraft:player') return;
    ev.deadEntity.addTag('deadEntity');
    system.runTimeout(() => {
        ev.deadEntity.removeTag('deadEntity');
    }, 1)
});
world.afterEvents.projectileHitEntity.subscribe(ev => {
    const projectileSource = ev.source;
    if (!projectileSource) return;
    const projectileHitEntity = ev.getEntityHit()?.entity;
    projectileSource?.addTag('projectileSourceHitEntity');
    projectileSource?.addTag(`projectileSourceHitEntityProjectileId:${ev.projectile.typeId.replace('minecraft:', '')}`);
    projectileHitEntity && projectileSource?.addTag(`projectileSourceHitEntityEntityId:${projectileHitEntity?.typeId}`);
    removeTag(projectileSource, 'projectileSourceHitEntity');
    projectileHitEntity && projectileHitEntity?.addTag('projectileHitEntity');
    projectileHitEntity && projectileHitEntity?.addTag(`projectileHitEntityProjectileId:${ev.projectile.typeId.replace('minecraft:', '')}`);
    removeTag(projectileHitEntity, 'projectileHitEntity');
});
world.afterEvents.projectileHitBlock.subscribe(ev => {
    const projectileHitBlock = ev.getBlockHit().block;
    const projectileSource = ev.source;
    if (!projectileSource) return;
    projectileSource?.addTag('projectileSourceHitBlock');
    projectileSource?.addTag(`projectileSourceHitBlockProjectileId:${ev.projectile.typeId.replace('minecraft:', '')}`);
    projectileHitBlock && projectileSource.addTag(`projectileSourceHitBlockBlockId:${projectileHitBlock.typeId.replace('minecraft:', '')}`);
    removeTag(projectileSource, 'projectileSourceHitBlock');
});
world.beforeEvents.playerInteractWithEntity.subscribe(ev => {
    system.run(() => {
        ev.player.addTag('interactWithEntity');
        ev.target && ev.player.addTag('interactWithEntity:' + ev.target.typeId.replace('minecraft:', ''));
        removeTag(ev.player, 'interactWithEntity');
    });
});
world.beforeEvents.playerInteractWithBlock.subscribe(ev => handleBlockEvent(ev.player, ev.block.typeId.replace('minecraft:', ''), 'blockInteract', ev.block.location, ev.block.dimension));
world.beforeEvents.playerBreakBlock.subscribe(ev => handleBlockEvent(ev.player, ev.block.typeId.replace('minecraft:', ''), 'blockBreak', ev.block.location, ev.block.dimension));
world.beforeEvents.playerPlaceBlock.subscribe(ev => handleBlockEvent(ev.player, ev.permutationToPlace.type.id.replace('minecraft:', ''), 'blockPlace', ev.block.location, ev.block.dimension));
world.afterEvents.entityHitBlock.subscribe(ev => handleBlockEvent(ev.damagingEntity, ev.hitBlockPermutation.type.id.replace('minecraft:', ''), 'hitBlock', ev.hitBlock.location, ev.hitBlock.dimension));

world.beforeEvents.chatSend.subscribe(ev => checkDisable(ev, 'chat'));
world.beforeEvents.playerBreakBlock.subscribe(ev => checkDisable(ev, 'break', 'disable_break_block', ev.block.typeId, { dimension: ev.dimension, location: ev.block.location }));
world.beforeEvents.playerPlaceBlock.subscribe(ev => checkDisable(ev, 'place', 'disable_place_block', ev.permutationToPlace.type.id, { dimension: ev.dimension, location: ev.block.location }));
world.beforeEvents.playerInteractWithBlock.subscribe(ev => checkDisable(ev, 'blockInteract', 'disable_interact_with_block', ev.block.typeId, { dimension: ev.block.dimension, location: ev.block.location }));
world.beforeEvents.playerInteractWithEntity.subscribe(ev => checkDisable(ev, 'entityInteract', 'disable_interact_with_entity', ev.target.typeId));
world.beforeEvents.entityHurt.subscribe(ev => checkDisable(ev, 'entityHurt', 'disable_hurt_with_entity', ev.hurtEntity.typeId))
world.beforeEvents.entityItemPickup.subscribe(ev => checkDisable(ev, 'itemPickup', 'disable_item_pickup', ev.item.getComponent('item').itemStack.typeId))

world.beforeEvents.entityHurt.subscribe(ev => {
    const attacker = ev.damageSource?.damagingEntity;
    if (!attacker || attacker.typeId !== 'minecraft:player') return;
    if (ev.hurtEntity.typeId !== 'minecraft:player') return;
    if (attacker.id === ev.hurtEntity.id) return;
    const attackerTeam = getPlayerTeamName(attacker);
    if (!attackerTeam) return;
    const victimTeam = getPlayerTeamName(ev.hurtEntity);
    if (attackerTeam === victimTeam) {
        ev.cancel = true;
    }
});

world.afterEvents.itemUse.subscribe(ev => {
    ev.source.addTag('itemUse:' + ev.itemStack.typeId.replace('minecraft:', ''));
    ev.itemStack.nameTag && ev.source.addTag('itemUseNameTag:' + ev.itemStack.nameTag.replace(/\n/g, '<br>'));
    ev.source.addTag('itemUse');
    removeTag(ev.source, 'itemUse')
});
world.afterEvents.itemCompleteUse.subscribe(ev => {
    const item = ev.itemStack;
    ev.source.addTag('itemCompleteConsume');
    ev.source.addTag(`itemCompleteConsume:${item.typeId.replace('minecraft:', '')}`);
    item?.nameTag && ev.source.addTag(`itemCompleteConsumeNameTag:${item.nameTag.replace(/\n/g, '<br>')}`);
    removeTag(ev.source, 'itemCompleteConsume');
});
world.afterEvents.itemStopUse.subscribe(ev => {
    const item = ev.itemStack;
    ev.source.addTag('itemStopConsume');
    ev.source.addTag(`itemStopConsume:${item?.typeId?.replace('minecraft:', '')}`);
    item?.nameTag && ev.source.addTag(`itemStopConsumeNameTag:${item.nameTag.replace(/\n/g, '<br>')}`);
    removeTag(ev.source, 'itemStopConsume');
});
world.afterEvents.itemStartUse.subscribe(ev => {
    const item = ev.itemStack;
    ev.source.addTag('itemStartConsume');
    ev.source.addTag(`itemStartConsume:${item.typeId.replace('minecraft:', '')}`);
    item?.nameTag && ev.source.addTag(`itemStartConsumeNameTag:${item.nameTag.replace(/\n/g, '<br>')}`);
    removeTag(ev.source, 'itemStartConsume');
});
system.runInterval(() => {
    const worldscores = world.scoreboard.getObjective('world');
    const entities = world.getDimension('minecraft:overworld').getEntities();
    const players = entities.filter(plr => plr.typeId === 'minecraft:player');
    const items = entities.filter(item => item.typeId === 'minecraft:item');
    const mobs = entities.filter(mob => mob.typeId !== 'minecraft:player' && mob.typeId !== 'minecraft:item');
    const timeOfDay = world.getTimeOfDay();
    const day = world.getDay();
    const moon = world.getMoonPhase();
    worldscores.setScore('day', day)
    worldscores.setScore('timeOfDay', timeOfDay)
    worldscores.setScore('allEntities', entities.length);
    worldscores.setScore('players', players.length);
    worldscores.setScore('items', items.length);
    worldscores.setScore('mobs', mobs.length)
    worldscores.setScore('moonPhase', moon);
}, 5);
world.afterEvents.weatherChange.subscribe(ev => {
    const weather = world.scoreboard.getObjective('world');
    const weatherScores = { Clear: 0, Rain: 1, Thunder: 2 };
    weather.setScore('weatherState', weatherScores[ev.newWeather] ?? 0);
});

world.beforeEvents.chatSend.subscribe(ev => {
    const updatedMessage = chatSelectorsAndNumbers(ev.sender, ev.message);
    system.run(() => {
        ev.sender.addTag(`chatSend:${updatedMessage}`);
        ev.sender.addTag('chatSend')
        ev.sender.addTag('chatSend:' + ev.message.slice(0, 50));
        removeTag(ev.sender, 'chatSend')
    })
    const disabled_score = world.scoreboard.getObjective('disable_message');
    const message_list = disabled_score.getParticipants();
    for (const m of message_list) {
        if (ev.message === m.displayName || m.displayName === 'all' || updatedMessage === m.displayName) {
            ev.cancel = true;
        }
    }
});
world.afterEvents.playerDimensionChange.subscribe(ev => {
    ev.player.addTag('dimensionChange');
    ev.player.addTag(`dimensionChangeTo:${ev.toDimension.id.replace('minecraft:', '')}`);
    ev.player.addTag(`dimensionChangeFrom:${ev.fromDimension.id.replace('minecraft:', '')}`);
    removeTag(ev.player, 'dimensionChange');
});
world.afterEvents.playerGameModeChange.subscribe(ev => {
    ev.player.addTag('gamemodeChange');
    ev.player.addTag(`gamemodeChangeTo:${ev.toGameMode}`);
    ev.player.addTag(`gamemodeChangeFrom:${ev.fromGameMode}`);
    removeTag(ev.player, 'gamemodeChange');
});

system.runInterval(() => {
    for (const player of world.getPlayers()) {
        const hunger = world.scoreboard.getObjective('hunger');
        const airSupply = world.scoreboard.getObjective('airSupply');
        const level = world.scoreboard.getObjective('level');
        const earnedAtCurrentLevel = world.scoreboard.getObjective('xpEarnedCurrentLevel');
        const totalNeededToNextLevel = world.scoreboard.getObjective('totalXpNeededToNextLevel');
        const neededToNextLevel = world.scoreboard.getObjective('xpNeededToNextLevel');
        hunger.setScore(player, player.getComponent('minecraft:player.hunger').currentValue)
        airSupply.setScore(player, player.getComponent("minecraft:breathable").airSupply);
        level.setScore(player, player.level);
        earnedAtCurrentLevel.setScore(player, player.xpEarnedAtCurrentLevel);
        totalNeededToNextLevel.setScore(player, player.totalXpNeededForNextLevel);
        neededToNextLevel.setScore(player, getScore(player, 'totalXpNeededToNextLevel') - getScore(player, 'xpEarnedCurrentLevel'));
        setDimensionTag(player, player.dimension.id.replace('minecraft:', ''));
        const lastLevel = player.getDynamicProperty('lastLevel') ?? 0;
        if (lastLevel != player.level && lastLevel < player.level) {
            player.setDynamicProperty('lastLevel', player.level);
            player.addTag('levelUp');
            removeTag(player, 'levelUp');
        } else if (lastLevel > player.level) {
            player.setDynamicProperty('lastLevel', player.level);
        }
    }
}, 5);

system.runInterval(() => {
    const entities = dimensions.flatMap(dimensionId => {
        const dimension = world.getDimension(dimensionId);
        const dimensionsEntities = dimension.getEntities({ tags: ['BCD'], excludeTypes: ['item'] });
        return dimensionsEntities;
    });
    entities.forEach(entity => {
        const tpX = getTpScore(entity, 'tpX');
        const tpY = getTpScore(entity, 'tpY');
        const tpZ = getTpScore(entity, 'tpZ');
        if (!isNaN(tpX) && !isNaN(tpY) && !isNaN(tpZ)) {
            let dimension = entity.dimension;
            const tDimension = entity.getTags().find(tag => tag.startsWith('tpDimension:'));
            if (tDimension && dimensions.includes(tDimension.slice(12))) {
                dimension = world.getDimension(tDimension.replace('tpDimension:', ''));
                entity.removeTag(tDimension);
            } else if (tDimension) {
                entity.removeTag(tDimension);
            }
            entity.teleport({ x: tpX, y: tpY, z: tpZ }, { dimension: dimension });
            removeScore(entity, 'tpX');
            removeScore(entity, 'tpY');
            removeScore(entity, 'tpZ');
        }
    })
    const players = world.getAllPlayers()
    for (const player of players) {
        const current = player.getComponent('minecraft:health').currentValue
        const health = world.scoreboard.getObjective('health');
        const spawnX = world.scoreboard.getObjective('spawnX');
        const spawnY = world.scoreboard.getObjective('spawnY');
        const spawnZ = world.scoreboard.getObjective('spawnZ');
        const x = world.scoreboard.getObjective('x');
        const y = world.scoreboard.getObjective('y');
        const z = world.scoreboard.getObjective('z');
        const selectedSlot = world.scoreboard.getObjective('selectedSlot');
        const speedScore = world.scoreboard.getObjective('velocity');
        const velocity = player.getVelocity();
        const xSpeed = velocity.x;
        const zSpeed = velocity.z;
        const speed = parseInt((Math.sqrt(xSpeed ** 2 + zSpeed ** 2) * 20).toFixed(0));

        const playerTags = player.getTags();

        selectedSlot.setScore(player, player.selectedSlotIndex);
        x.setScore(player, Math.floor(player.location.x));
        y.setScore(player, Math.floor(player.location.y));
        z.setScore(player, Math.floor(player.location.z));

        const spawnCords = player.getSpawnPoint();
        const currentDimension = spawnCords?.dimension?.id?.replace('minecraft:', '') ?? 'overworld';
        playerTags
            .filter(tag => tag.startsWith('spawnDimension:') && tag !== `spawnDimension:${currentDimension}`)
            .forEach(tag => player.removeTag(tag));

        if (!player.hasTag(`spawnDimension:${currentDimension}`)) {
            player.addTag(`spawnDimension:${currentDimension}`);
        }
        const playerOS = player.clientSystemInfo.platformType;
        playerTags
            .filter(tag => tag.startsWith('os:') && tag !== `os:${playerOS}`)
            .forEach(tag => player.removeTag(tag));

        if (!player.hasTag(`os:${playerOS}`)) {
            player.addTag(`os:${playerOS}`);
        }
        Object.values(InputButton).forEach(button => {
            const state = player.inputInfo.getButtonState(button);
            player.getTags().filter(tag => tag.startsWith(`input${button}`)).forEach(tag => player.removeTag(tag));
            player.addTag(`input${button}:${state}`);
        });
        const permissionLevel = player.playerPermissionLevel;
        ['isVisitor', 'isMember', 'isOp', 'isCustomPermissionLevel'].forEach((tag, index) => {
            (permissionLevel === index ? player.addTag(tag) : player.removeTag(tag));
        });
        spawnCords?.x ? spawnX.setScore(player, spawnCords.x) : spawnX.hasParticipant(player) ? spawnX.removeParticipant(player) : null;
        spawnCords?.y ? spawnY.setScore(player, spawnCords.y) : spawnY.hasParticipant(player) ? spawnY.removeParticipant(player) : null;
        spawnCords?.z ? spawnZ.setScore(player, spawnCords.z) : spawnZ.hasParticipant(player) ? spawnZ.removeParticipant(player) : null;

        speedScore.setScore(player, speed);
        health.setScore(player, current);

        const tags = [
            'isFalling', 'isClimbing', 'isFlying', 'isGliding', 'isInWater',
            'isJumping', 'isOnGround', 'isSneaking', 'isSprinting', 'isSwimming',
            'isSleeping', 'isEmoting', 'isCrawling'
        ];
        tags.forEach(tag => applyTagIfTrue(player, tag));

        const isMoving = player.getVelocity().x ** 2 + player.getVelocity().y ** 2 + player.getVelocity().z ** 2 >= 0.000009;
        isMoving ? player.addTag('isMoving') : player.removeTag('isMoving')
        getNeccesaryItemTags(player);

        const isRiding = player.getComponent('riding');
        rideableFunction(isRiding, player)
        let blockFromViewDirection = 'air'
        let blockInView;
        if (player?.getBlockFromViewDirection({ maxDistance: 20 })) {
            const blockFromViewDirectionId = player.getBlockFromViewDirection({ maxDistance: 20 }).block
            blockFromViewDirection = blockFromViewDirectionId.typeId.replace('minecraft:', '');
            const locationBlock = blockFromViewDirectionId.location;
            blockInView = locationBlock;
        }
        const tpX = getTpScore(player, 'tpX');
        const tpY = getTpScore(player, 'tpY');
        const tpZ = getTpScore(player, 'tpZ');
        if (!isNaN(tpX) && !isNaN(tpY) && !isNaN(tpZ)) {
            let dimension = player.dimension;
            const tDimension = playerTags.find(tag => tag.startsWith('tpDimension:'));
            if (tDimension && dimensions.includes(tDimension.slice(12))) {
                dimension = world.getDimension(tDimension.replace('tpDimension:', ''));
                player.removeTag(tDimension);
            } else if (tDimension) {
                player.removeTag(tDimension);
            }
            player.teleport({ x: tpX, y: tpY, z: tpZ }, { dimension: dimension });
            removeScore(player, 'tpX');
            removeScore(player, 'tpY');
            removeScore(player, 'tpZ');
        }
        const knX = getTpScore(player, 'applyKBX');
        const knZ = getTpScore(player, 'applyKBZ');
        const knsV = getTpScore(player, 'applyKBV');
        if (!isNaN(knX) && !isNaN(knZ) && !isNaN(knsV)) {
            player.applyKnockback({ x: knX, z: knZ }, knsV / 10)
            removeScore(player, 'applyKBX');
            removeScore(player, 'applyKBZ');
            removeScore(player, 'applyKBV');
        }
        const vecX = getScore(player, 'vectorX');
        const vecY = getScore(player, 'vectorY');
        const vecZ = getScore(player, 'vectorZ');
        const vecXAxis = getScore(player, 'vectorXaxis');
        const vecYAxis = getScore(player, 'vectorYaxis');
        const vecZAxis = getScore(player, 'vectorZaxis');
        if (vecX !== 0 || vecY !== 0 || vecZ !== 0 || vecXAxis !== 0 || vecYAxis !== 0 || vecZAxis !== 0) {
            let targetX = 0;
            let targetY = 0;
            let targetZ = 0;
            if (vecX !== 0 || vecY !== 0 || vecZ !== 0) {
                const { x: pitchDeg, y: yawDeg } = player.getRotation();
                const yaw = yawDeg * Math.PI / 180;
                const pitch = pitchDeg * Math.PI / 180;
                const forwardX = -Math.sin(yaw) * Math.cos(pitch);
                const forwardY = -Math.sin(pitch);
                const forwardZ = Math.cos(yaw) * Math.cos(pitch);
                const upPitch = pitch - Math.PI / 2;
                const upX = -Math.sin(yaw) * Math.cos(upPitch);
                const upY = -Math.sin(upPitch);
                const upZ = Math.cos(yaw) * Math.cos(upPitch);
                const rightX = -Math.cos(yaw);
                const rightZ = -Math.sin(yaw);
                const scaledX = vecX / 100;
                const scaledY = vecY / 100;
                const scaledZ = vecZ / 100;
                targetX += forwardX * scaledX + upX * scaledY + rightX * scaledZ;
                targetY += forwardY * scaledX + upY * scaledY;
                targetZ += forwardZ * scaledX + upZ * scaledY + rightZ * scaledZ;
            }
            if (vecXAxis !== 0 || vecYAxis !== 0 || vecZAxis !== 0) {
                targetX += vecXAxis / 100;
                targetY += vecYAxis / 100;
                targetZ += vecZAxis / 100;
            }
            const horizLenSq = targetX * targetX + targetZ * targetZ;
            if (horizLenSq > 0) {
                const horizLen = Math.sqrt(horizLenSq);
                const unitX = targetX / horizLen;
                const unitZ = targetZ / horizLen;
                const velocity = player.getVelocity();
                const currentAlong = velocity.x * unitX + velocity.z * unitZ;
                const speedDiff = horizLen - currentAlong;
                player.applyImpulse({ x: unitX * speedDiff, y: 0, z: unitZ * speedDiff });
            }
            if (targetY !== 0) {
                const velocity = player.getVelocity();
                const velocityDiffY = targetY - velocity.y;
                if (velocityDiffY !== 0) {
                    const maxStep = 0.35;
                    const step = Math.max(-maxStep, Math.min(maxStep, velocityDiffY));
                    player.applyImpulse({ x: 0, y: step, z: 0 });
                }
            }
        }
        getBlockFromViewDirection(player, blockFromViewDirection, blockInView);
        getEntitiesFromViewDirection(player);

    }
    effectControl(players);
    enchantmentControl(players);
}, 1);
world.afterEvents.playerSpawn.subscribe(ev => {
    const uuid = parseInt(ev.player.id.slice(0, -4));
    world.scoreboard.getObjective('playerUUID')?.setScore(ev.player, uuid);
    rememberKnownPlayer(ev.player.name, uuid);
    flushQueuedScoreboardChanges(ev.player);
    ev.player.addTag('playerSpawn');
    removeTag(ev.player, 'playerSpawn');
    if (ev.initialSpawn) {
        ev.player.addTag('playerInitialSpawn');
        removeTag(ev.player, 'playerInitialSpawn');
    }
});
world.beforeEvents.playerLeave.subscribe(ev => {
    const uuid = getLivePlayerUuid(ev.player);
    rememberKnownPlayer(ev.player.name, uuid);
});
const swingCache = new Map();
world.afterEvents.playerSwingStart.subscribe(ev => {
    const player = ev.player;
    const source = ev.swingSource;
    const tick = system.currentTick;
    let data = swingCache.get(player.id);
    if (!data) {
        data = {};
        swingCache.set(player.id, data);
    }
    data[source] = tick + 1;
    player.addTag("playerSwing");
    player.addTag(`playerSwing:${source}`);
});

system.runInterval(() => {
    const tick = system.currentTick;
    for (const [playerId, sources] of swingCache) {
        const player = world.getAllPlayers().find(p => p.id === playerId);
        if (!player) {
            swingCache.delete(playerId);
            continue;
        }
        for (const source in sources) {
            if (sources[source] <= tick) {
                player.removeTag(`playerSwing:${source}`);
                delete sources[source];
            }
        }
        if (Object.keys(sources).length === 0) {
            player.removeTag("playerSwing");
            swingCache.delete(playerId);
        }
    }
});

const lastTick = {};
world.beforeEvents.playerInteractWithBlock.subscribe(ev => {
    if (ev.itemStack?.typeId === 'bcd:id_stick' && !lastTick[ev.player.name]) {
        ev.player.sendMessage('§5' + ev.block?.typeId)
        ev.cancel = true;
        lastTick[ev.player.name] = true;
        system.runTimeout(() => { lastTick[ev.player.name] = false }, 6)
    }
})
world.beforeEvents.playerInteractWithEntity.subscribe(ev => {
    if (ev.itemStack?.typeId === 'bcd:id_stick') {
        ev.player.sendMessage('§3' + ev.target?.typeId)
        ev.cancel = true;
    }
});