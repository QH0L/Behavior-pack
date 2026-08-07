import { ItemStack, ItemLockMode, EnchantmentType, EquipmentSlot, system, world } from "@minecraft/server";

// Maps a lowercase slot name (e.g. "offhand", "mainhand", "head") to the
// actual EquipmentSlot enum member the native API expects. The enum's keys
// are capitalized (EquipmentSlot.Offhand, EquipmentSlot.Mainhand, etc.) even
// though their underlying string values are lowercase — looking the value up
// by a lowercase key returned undefined, which is why this kept failing.
function fL(str) {
    const capitalized = str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
    return EquipmentSlot[capitalized] ?? str.toLowerCase();
}

// Absolute ceiling matching Bedrock's internal enchantment level storage (Int16).
const ENCHANT_LEVEL_HARD_CAP = 32767;

// Applies a list of {type, level} enchantments to an item's enchantable component.
// Levels are clamped to whatever the individual enchantment type actually supports
// (its own maxLevel), up to ENCHANT_LEVEL_HARD_CAP. `mode` is "add" (stacks/combines
// via addEnchantment) or "set" (overwrites any existing level for that type first).
function applyEnchantments(itemComponent, enchantmentList, mode) {
    if (!itemComponent || !Array.isArray(enchantmentList)) return;
    enchantmentList.forEach(enchantment => {
        if (!enchantment.type || !enchantment.level) {
            console.error("Error: Encantamiento inválido. Falta el tipo o el nivel.");
            return;
        }
        if (isNaN(enchantment.level) || enchantment.level < 1) {
            console.error(`Error: Nivel de encantamiento inválido: "${enchantment.level}". Debe ser un número entero positivo.`);
            return;
        }
        let enchantType;
        try {
            enchantType = new EnchantmentType(enchantment.type);
        } catch (error) {
            console.error(`Error: Tipo de encantamiento inválido "${enchantment.type}": ${error}`);
            return;
        }
        const requestedLevel = Math.floor(enchantment.level);
        const typeMax = Number.isFinite(enchantType.maxLevel) ? enchantType.maxLevel : ENCHANT_LEVEL_HARD_CAP;
        const finalLevel = Math.min(requestedLevel, typeMax, ENCHANT_LEVEL_HARD_CAP);
        try {
            if (mode === 'set' && itemComponent.hasEnchantment(enchantType)) {
                itemComponent.removeEnchantment(enchantType);
            }
            itemComponent.addEnchantment({ type: enchantType, level: finalLevel });
        } catch (error) {
            console.error(`Error: No se pudo aplicar el encantamiento "${enchantment.type}" nivel ${finalLevel}: ${error}`);
        }
    });
}

// Applies durability settings to an item's durability component (if it has one).
// customNBT.durability: absolute remaining durability (e.g. 10 uses left out of max).
// customNBT.giveDurability: relative adjustment to CURRENT remaining durability,
// e.g. -10 removes 10 uses, 10 adds 10 uses back. Only meaningful for editItem,
// where the item already has an existing damage state to adjust from.
// Both are clamped to the item's real [0, maxDurability] range; items without a
// durability component (e.g. blocks, non-tool items) are silently ignored.
function applyDurability(durabilityComponent, customNBT) {
    const hasAbsolute = Number.isFinite(customNBT.durability);
    const hasRelative = Number.isFinite(customNBT.giveDurability);
    if (!durabilityComponent) {
        if (hasAbsolute || hasRelative) {
            console.warn("Advertencia: Este item no tiene durabilidad, se ignora el ajuste.");
        }
        return;
    }
    const maxDurability = durabilityComponent.maxDurability;
    if (hasAbsolute) {
        const remaining = Math.max(0, Math.min(Math.floor(customNBT.durability), maxDurability));
        durabilityComponent.damage = maxDurability - remaining;
    } else if (hasRelative) {
        const currentRemaining = maxDurability - durabilityComponent.damage;
        const newRemaining = Math.max(0, Math.min(currentRemaining + Math.floor(customNBT.giveDurability), maxDurability));
        durabilityComponent.damage = maxDurability - newRemaining;
    }
}


system.afterEvents.scriptEventReceive.subscribe(ev => {
    if (ev.id.startsWith('inventory')) {
        switch (ev.id.split(':')[1]) {
            case 'swapitems':
                swamp(ev);
                break;
            case 'replaceitem':
                replaceAdd(ev);
                break;
            case 'additem':
                replaceAdd(ev);
                break;
            case 'edititem':
                editItem(ev);
                break;
            case 'spawnitem':
                spawnItem(ev);
                break;
            case 'save':
                saveInventory(ev);
                break;
            case 'load':
                loadInventory(ev);
                break;
            case 'listsaves':
                listSaves(ev);
                break;
            case 'deletesave':
                deleteSave(ev);
                break;
        }
    }
    else if (ev.id == 'entity:editentity') {
        editentity(ev)
    } else if (ev.id.startsWith('bcd')) {
        const data = ev.message;

    }
});


function editentity(ev) {
    const entity = ev.sourceEntity;
    if (!entity) {
        console.error("Error: No se encontró la entidad que envió el evento.");
        return;
    }
    const messageData = ev.message;
    if (!messageData) {
        console.error("Error: No se recibió ningún mensaje.");
        return;
    }
    let customNBT = {};
    const jsonStartIndex = messageData.indexOf("{");
    if (jsonStartIndex !== -1) {
        const jsonString = messageData.slice(jsonStartIndex);
        try {
            customNBT = JSON.parse(jsonString);
        } catch (error) {
            console.warn("Advertencia: No se pudo analizar el NBT personalizado:", error);
        }
    };
    if (customNBT.nameTag) {
        entity.nameTag = customNBT.nameTag;
    }
    if (Number.isFinite(customNBT.health)) {
        const healthComponent = entity.getComponent('health');
        healthComponent.setCurrentValue(Math.min(customNBT.health, healthComponent.effectiveMax));

    }
    if (Number.isFinite(customNBT.healthHearts)) {
        // Whole-heart convenience input: 1 heart = 2 health points.
        const healthComponent = entity.getComponent('health');
        const requestedPoints = Math.floor(customNBT.healthHearts) * 2;
        healthComponent.setCurrentValue(Math.max(0, Math.min(requestedPoints, healthComponent.effectiveMax)));
    }
    if (Number.isFinite(customNBT.hunger)) {
        const hungerComponent = entity.getComponent('minecraft:player.hunger');
        if (hungerComponent) hungerComponent.setCurrentValue(Math.min(customNBT.hunger, hungerComponent.defaultValue))
    }
    if (customNBT.despawn) {
        entity.remove();
    }
}


function editItem(ev) {
    const player = ev.sourceEntity;
    if (!player) {
        console.error("Error: No se encontró el jugador que envió el evento.");
        return;
    }
    const messageData = ev.message;
    if (!messageData) {
        console.error("Error: No se recibió ningún mensaje.");
        return;
    }
    const args = messageData.split(" ");
    if (args.length < 2) {
        console.error("Error: El mensaje debe contener slot y datos a modificar.");
        return;
    }
    const slotType = args[0];
    let newItem;
    if (slotType.startsWith('slot.armor') || slotType.startsWith('slot.weapon')) {
        const equipSlot = slotType.split(".")[2];
        const equippable = player.getComponent('equippable');
        if (!equippable || !['head', 'chest', 'legs', 'feet', 'mainhand', 'offhand'].includes(equipSlot)) {
            console.error(`Error: El slot de equipamiento '${slotType}' no es válido.`);
            return;
        }
        newItem = equippable.getEquipment(fL(equipSlot)) ?? null;
    }
    else if (slotType.startsWith('slot.inventory')) {
        const inventory = player.getComponent('minecraft:inventory')?.container;
        const slotIndex = parseInt(slotType.split(".")[2]);
        if (!inventory || isNaN(slotIndex)) {
            console.error(`Error: El slot de inventario '${slotType}' no es válido.`);
            return;
        }
        newItem = inventory.getItem(slotIndex) ?? null;
    }
    if (!newItem) return console.warn('Error: No hay item para editar en ese slot');
    let customNBT = {};
    const jsonStartIndex = messageData.indexOf("{");
    if (jsonStartIndex !== -1) {
        const jsonString = messageData.slice(jsonStartIndex);
        try {
            customNBT = JSON.parse(jsonString);
        } catch (error) {
            console.warn("Advertencia: No se pudo analizar el NBT personalizado:", error);
        }
    };
    if (customNBT.amount && customNBT.amount > 0) {
        newItem.amount = customNBT.amount
    }
    if (customNBT.canPlaceOn) {
        newItem.setCanPlaceOn(customNBT.canPlaceOn);
    }
    if (customNBT.canDestroy) {
        newItem.setCanDestroy(customNBT.canDestroy);
    }
    if (customNBT.nameTag) {
        newItem.nameTag = customNBT.nameTag;
    }
    if (customNBT.lockMode) {
        newItem.lockMode = ItemLockMode[customNBT.lockMode] ?? 'none'
    }
    if (customNBT.keepOnDeath && typeof (customNBT.keepOnDeath) === "boolean") {
        newItem.keepOnDeath = customNBT.keepOnDeath;
    }
    if (customNBT.lore) {
        newItem.setLore(customNBT.lore);
    }
    const itemComponent = newItem.getComponent('minecraft:enchantable');
    // "enchantments" kept for backward compatibility, behaves like "addEnchantments"
    applyEnchantments(itemComponent, customNBT.enchantments, 'add');
    applyEnchantments(itemComponent, customNBT.addEnchantments, 'add');
    applyEnchantments(itemComponent, customNBT.setEnchantments, 'set');
    applyDurability(newItem.getComponent('minecraft:durability'), customNBT);
    if (customNBT.removeEnchantments && Array.isArray(customNBT.removeEnchantments) && itemComponent) {
        customNBT.removeEnchantments.forEach(enchantment => {
            itemComponent.removeEnchantment(enchantment);
        });
    }
    if (slotType.startsWith('slot.armor') || slotType.startsWith('slot.weapon')) {
        const equipSlot = slotType.split(".")[2];
        const equippable = player.getComponent('equippable');
        if (!equippable || !['head', 'chest', 'legs', 'feet', 'mainhand', 'offhand'].includes(equipSlot)) {
            console.error(`Error: El slot de equipamiento '${slotType}' no es válido.`);
            return;
        }
        equippable.setEquipment(fL(equipSlot), newItem);
    }
    else if (slotType.startsWith('slot.inventory')) {
        const inventory = player.getComponent('minecraft:inventory')?.container;
        const slotIndex = parseInt(slotType.split(".")[2]);
        if (!inventory || isNaN(slotIndex)) {
            console.error(`Error: El slot de inventario '${slotType}' no es válido.`);
            return;
        }
        inventory.setItem(slotIndex, newItem);
    }
}

function swamp(ev) {
    const player = ev.sourceEntity;
    if (!player) {
        console.error("Error: No se encontró el jugador que envió el evento.");
        return;
    }
    const messageData = ev.message;
    if (!messageData) {
        console.error("Error: No se recibió ningún mensaje.");
        return;
    }
    const args = messageData.split(" ");
    if (args.length !== 2) {
        console.error("Error: El mensaje debe contener exactamente dos ranuras.");
        return;
    }
    const sourceSlotType = args[0];
    const targetSlotType = args[1];
    const inventory = player.getComponent('minecraft:inventory')?.container;
    const equippable = player.getComponent('equippable');
    if (!inventory || !equippable) {
        console.error("Error: El jugador no tiene los componentes necesarios.");
        return;
    }
    function getSlotIndex(slotType) {
        const slotParts = slotType.split(".");
        if (slotParts.length !== 3) {
            console.warn(`Error: Slot '${slotType}' no tiene el formato correcto.`);
            return null;
        }
        const index = parseInt(slotParts[2]);
        if (slotParts[1] == 'inventory' && isNaN(index) || index < 0 || index >= inventory.size) {
            console.warn(`Error: Índice de ranura '${slotType}' no válido. Debe ser un número entero positivo no mayor a ${inventory.size - 1}.`);
            return null;
        }
        return index;
    }
    function swapItems(sourceType, targetType) {
        const sourceSlotIndex = getSlotIndex(sourceType);
        const targetSlotIndex = getSlotIndex(targetType);
        if (sourceSlotIndex === null || targetSlotIndex === null) {
            return;
        }
        if ((sourceType.startsWith("slot.armor") || sourceType.startsWith("slot.weapon")) && targetType.startsWith("slot.inventory")) {
            const equipSlot = sourceType.split(".")[2];
            const equipItem = equippable.getEquipment(fL(equipSlot));
            const invItem = inventory.getItem(targetSlotIndex);
            equippable.setEquipment(fL(equipSlot), invItem ?? null);
            inventory.setItem(targetSlotIndex, equipItem ?? null);
        }
        else if (sourceType.startsWith("slot.inventory") && (targetType.startsWith("slot.armor") || targetType.startsWith("slot.weapon"))) {
            const itemFromInventory = inventory.getItem(sourceSlotIndex);
            const equipSlot = targetType.split(".")[2];
            const equipItem = equippable.getEquipment(fL(equipSlot));
            inventory.setItem(sourceSlotIndex, equipItem ?? null);
            equippable.setEquipment(fL(equipSlot), itemFromInventory ?? null);
        }
        else if (sourceType.startsWith("slot.inventory") && targetType.startsWith("slot.inventory")) {
            const itemFromInventory = inventory.getItem(sourceSlotIndex);
            const itemFromTarget = inventory.getItem(targetSlotIndex)
            inventory.setItem(sourceSlotIndex, itemFromTarget ?? null);
            inventory.setItem(targetSlotIndex, itemFromInventory ?? null);
        }
        else if ((sourceType.startsWith("slot.armor") || sourceType.startsWith("slot.weapon")) && (targetType.startsWith("slot.weapon") || targetType.startsWith("slot.armor"))) {
            const equipSlotSource = sourceType.split(".")[2];
            const equipItemSource = equippable.getEquipment(fL(equipSlotSource));
            const equipSlotTarget = targetType.split(".")[2];
            const equipItemTarget = equippable.getEquipment(fL(equipSlotTarget));
            equippable.setEquipment(fL(equipSlotSource), equipItemTarget ?? null);
            equippable.setEquipment(fL(equipSlotTarget), equipItemSource ?? null);
        }
        else {
            console.error(`Error: Combinación de ranuras no válida: ${sourceType} -> ${targetType}`);
        }
    }
    swapItems(sourceSlotType, targetSlotType);
}

function spawnItem(ev) {
    const player = ev.sourceEntity ?? ev.sourceBlock;
    if (!player) {
        console.error("Error: No se encontró el jugador que envió el evento.");
        return;
    }
    const messageData = ev.message;
    if (!messageData) {
        console.error("Error: No se recibió ningún mensaje.");
        return;
    }
    const args = messageData.split(" ");
    if (args.length < 1) {
        console.error("Error: El mensaje debe contener al menos el item.");
        return;
    }
    const playerPos = player.location;

    const location = {
        x: args[0] === "~" ? playerPos.x : args[0].startsWith("~") ? playerPos.x + parseFloat(args[0].slice(1) || "0") : parseFloat(args[0]),
        y: args[1] === "~" ? playerPos.y : args[1].startsWith("~") ? playerPos.y + parseFloat(args[1].slice(1) || "0") : parseFloat(args[1]),
        z: args[2] === "~" ? playerPos.z : args[2].startsWith("~") ? playerPos.z + parseFloat(args[2].slice(1) || "0") : parseFloat(args[2])
    };

    const itemName = args[3];
    const amount = parseInt(args[4]);
    let customNBT = {};
    let dimension = "overworld";
    const jsonStartIndex = messageData.indexOf("{");
    if (jsonStartIndex !== -1) {
        const jsonString = messageData.slice(jsonStartIndex);
        try {
            customNBT = JSON.parse(jsonString);
        } catch (error) {
            console.warn("Advertencia: No se pudo analizar el NBT personalizado:", error);
        }
    }
    const itemType = itemName;
    const newItem = new ItemStack(itemType, amount);
    if (customNBT.nameTag) {
        newItem.nameTag = customNBT.nameTag;
    }
    if (customNBT.canPlaceOn) {
        newItem.setCanPlaceOn(customNBT.canPlaceOn);
    }
    if (customNBT.canDestroy) {
        newItem.setCanDestroy(customNBT.canDestroy);
    }
    if (customNBT.lockMode) {
        newItem.lockMode = ItemLockMode[customNBT.lockMode] ?? 'none'
    }
    if (customNBT.keepOnDeath && typeof (customNBT.keepOnDeath) === "boolean") {
        newItem.keepOnDeath = customNBT.keepOnDeath;
    }
    if (customNBT.lore) {
        newItem.setLore(customNBT.lore)
    }
    if (customNBT.dimension) {
        dimension = customNBT.dimension;
    }
    const itemComponent = newItem.getComponent('minecraft:enchantable');
    applyEnchantments(itemComponent, customNBT.enchantments, 'add');
    applyEnchantments(itemComponent, customNBT.addEnchantments, 'add');
    applyEnchantments(itemComponent, customNBT.setEnchantments, 'set');
    applyDurability(newItem.getComponent('minecraft:durability'), customNBT);
    try {
        world.getDimension(dimension).spawnItem(newItem, location);
    } catch (error) {
        console.error("Error: " + error);
    }
}

function replaceAdd(ev) {
    const player = ev.sourceEntity;
    if (!player) {
        console.error("Error: No se encontró el jugador que envió el evento.");
        return;
    }
    const addItem = ev.id === 'inventory:additem';
    const messageData = ev.message;
    if (!messageData) {
        console.error("Error: No se recibió ningún mensaje.");
        return;
    }
    const args = messageData.split(" ");
    if ((!addItem && args.length < 2) || (addItem && args.length < 1)) {
        console.error("Error: El mensaje debe contener al menos el slot y el item.");
        return;
    }
    const slotType = args[0];
    const itemName = !addItem ? args[1] : args[0];
    const amount = !addItem ? parseInt(args[2]) || 1 : parseInt(args[1]);
    let customNBT = {};
    const jsonStartIndex = messageData.indexOf("{");
    if (jsonStartIndex !== -1) {
        const jsonString = messageData.slice(jsonStartIndex);
        try {
            customNBT = JSON.parse(jsonString);
        } catch (error) {
            console.warn("Advertencia: No se pudo analizar el NBT personalizado:", error);
        }
    }
    const itemType = itemName;
    const newItem = new ItemStack(itemType, amount);
    if (customNBT.nameTag) {
        newItem.nameTag = customNBT.nameTag;
    }
    if (customNBT.lockMode) {
        newItem.lockMode = ItemLockMode[customNBT.lockMode] ?? 'none'
    }
    if (customNBT.keepOnDeath && typeof (customNBT.keepOnDeath) === "boolean") {
        newItem.keepOnDeath = customNBT.keepOnDeath;
    }
    if (customNBT.canPlaceOn) {
        newItem.setCanPlaceOn(customNBT.canPlaceOn);
    }
    if (customNBT.canDestroy) {
        console.warn(JSON.stringify(customNBT.canDestroy))
        newItem.setCanDestroy(customNBT.canDestroy);
    }
    if (customNBT.lore) {
        newItem.setLore(customNBT.lore)
    }
    const itemComponent = newItem.getComponent('minecraft:enchantable');
    applyEnchantments(itemComponent, customNBT.enchantments, 'add');
    applyEnchantments(itemComponent, customNBT.addEnchantments, 'add');
    applyEnchantments(itemComponent, customNBT.setEnchantments, 'set');
    applyDurability(newItem.getComponent('minecraft:durability'), customNBT);
    if (addItem) {
        const inventory = player.getComponent('minecraft:inventory')?.container;
        if (!inventory) {
            console.error(`Error: No se encontró inventario`);
            return;
        }
        inventory.addItem(newItem)
    }
    else if (slotType.startsWith("slot.inventory")) {
        const inventory = player.getComponent('minecraft:inventory')?.container;
        const slotIndex = parseInt(slotType.split(".")[2]);
        if (!inventory || isNaN(slotIndex)) {
            console.error(`Error: El slot de inventario '${slotType}' no es válido.`);
            return;
        }
        inventory.setItem(slotIndex, newItem);
    }
    else if (slotType.startsWith("slot.armor") || slotType.startsWith("slot.weapon")) {
        const equipSlot = slotType.split(".")[2];
        const equippable = player.getComponent('equippable');
        if (!equippable || !['head', 'chest', 'legs', 'feet', 'mainhand', 'offhand'].includes(equipSlot)) {
            console.error(`Error: El slot de equipamiento '${slotType}' no es válido.`);
            return;
        }
        equippable.setEquipment(fL(equipSlot), newItem);
    } else {
        console.error(`Error: Tipo de slot '${slotType}' no reconocido.`);
    }
}


// ---------------------------------------------------------------------------
// Inventory save/load
//   /scriptevent inventory:save <name>                 - save YOUR inventory
//   /scriptevent inventory:load <name>                 - load YOUR OWN save
//   /scriptevent inventory:load <player> <name>         - load a save that
//                                                          belongs to <player>
//                                                          onto yourself
//   /scriptevent inventory:listsaves [player]           - list save names
//   /scriptevent inventory:deletesave <name>            - delete your own save
//
// <player> can be either that player's current username (case-insensitive)
// or their raw persistent id (the same id shown by things like
// player.id) - typing the id works even if that player has never been
// resolvable by name, or if two players briefly share a name.
//
// Saves are stored as WORLD dynamic properties (not on the player entity),
// keyed by the *owning* player's persistent id, so a save can be loaded by
// someone else even while the original owner is offline. A separate
// world-level name->id map is kept up to date every time a player runs any
// of these commands, so usernames can be resolved back to ids later.
// ---------------------------------------------------------------------------
const INV_SAVE_PREFIX = 'invSave:';
const INV_NAME_MAP_PREFIX = 'invNameMap:';
const EQUIPMENT_SLOTS = ['head', 'chest', 'legs', 'feet', 'mainhand', 'offhand'];
// Dynamic property string values are capped at 32767 characters by the engine;
// this leaves comfortable headroom below that hard limit.
const INV_SAVE_MAX_JSON_LENGTH = 30000;
// Dynamic property identifiers are capped at 100 characters by the engine.
const INV_SAVE_MAX_NAME_LENGTH = 60;

// Records the calling player's current name -> id mapping so other players
// can later look their saves up by username instead of needing their id.
function rememberPlayerIdentity(player) {
    try {
        world.setDynamicProperty(INV_NAME_MAP_PREFIX + player.name.toLowerCase(), player.id);
    } catch (error) {
        console.error('Error: No se pudo actualizar el mapa de nombres: ' + error);
    }
}

// Resolves a typed identifier (username or raw id) to the persistent player
// id used as the save's storage key. Falls back to treating the identifier
// as an id verbatim if no matching username is found.
function resolvePlayerId(identifier) {
    const mapped = world.getDynamicProperty(INV_NAME_MAP_PREFIX + identifier.toLowerCase());
    return typeof mapped === 'string' ? mapped : identifier;
}

// Converts a live ItemStack into a plain, JSON-safe object capturing amount,
// name tag, lore, enchantments and remaining durability (plus lock mode /
// keepOnDeath / can place on / can destroy, for a full restore). Only fields
// that are actually set on the item are included, to keep saves compact.
function serializeItem(item) {
    const data = { id: item.typeId, amount: item.amount };
    if (item.nameTag) data.nameTag = item.nameTag;
    const lore = item.getLore();
    if (lore && lore.length) data.lore = lore;
    if (item.keepOnDeath) data.keepOnDeath = true;
    if (item.lockMode && item.lockMode !== ItemLockMode.None) data.lockMode = item.lockMode;
    const canPlaceOn = item.getCanPlaceOn();
    if (canPlaceOn && canPlaceOn.length) data.canPlaceOn = canPlaceOn;
    const canDestroy = item.getCanDestroy();
    if (canDestroy && canDestroy.length) data.canDestroy = canDestroy;
    const enchantable = item.getComponent('minecraft:enchantable');
    if (enchantable) {
        const enchantments = enchantable.getEnchantments();
        if (enchantments.length) {
            data.enchantments = enchantments.map(enchantment => ({ type: enchantment.type.id, level: enchantment.level }));
        }
    }
    const durability = item.getComponent('minecraft:durability');
    if (durability) {
        data.durability = durability.maxDurability - durability.damage;
    }
    return data;
}

// Rebuilds a real ItemStack from data produced by serializeItem, reusing the
// same applyEnchantments/applyDurability helpers used by additem/edititem so
// behavior (level clamping, etc.) stays consistent across the whole addon.
function deserializeItem(data) {
    const item = new ItemStack(data.id, data.amount ?? 1);
    if (data.nameTag) item.nameTag = data.nameTag;
    if (data.lore) item.setLore(data.lore);
    if (data.keepOnDeath) item.keepOnDeath = true;
    if (data.lockMode) item.lockMode = data.lockMode;
    if (data.canPlaceOn) item.setCanPlaceOn(data.canPlaceOn);
    if (data.canDestroy) item.setCanDestroy(data.canDestroy);
    if (data.enchantments && data.enchantments.length) {
        applyEnchantments(item.getComponent('minecraft:enchantable'), data.enchantments, 'add');
    }
    if (Number.isFinite(data.durability)) {
        applyDurability(item.getComponent('minecraft:durability'), { durability: data.durability });
    }
    return item;
}

function saveInventory(ev) {
    const player = ev.sourceEntity;
    if (!player || player.typeId !== 'minecraft:player') {
        console.error("Error: No se encontró el jugador que envió el evento.");
        return;
    }
    const saveName = (ev.message ?? '').trim();
    if (!saveName) {
        player.sendMessage('§cUsage: /scriptevent inventory:save <name>');
        return;
    }
    if (saveName.length > INV_SAVE_MAX_NAME_LENGTH) {
        player.sendMessage(`§cError: Save name is too long (max ${INV_SAVE_MAX_NAME_LENGTH} characters).`);
        return;
    }
    rememberPlayerIdentity(player);
    const inventory = player.getComponent('minecraft:inventory')?.container;
    const equippable = player.getComponent('equippable');
    if (!inventory || !equippable) {
        console.error("Error: El jugador no tiene los componentes necesarios.");
        return;
    }
    const container = [];
    for (let i = 0; i < inventory.size; i++) {
        const item = inventory.getItem(i);
        if (!item) continue;
        container.push({ slot: i, ...serializeItem(item) });
    }
    const equipment = {};
    EQUIPMENT_SLOTS.forEach(slot => {
        const item = equippable.getEquipment(fL(slot));
        if (item) equipment[slot] = serializeItem(item);
    });
    const saveData = { container, equipment, selectedSlot: player.selectedSlotIndex };
    const json = JSON.stringify(saveData);
    if (json.length > INV_SAVE_MAX_JSON_LENGTH) {
        player.sendMessage('§cError: This inventory is too large to save (too many enchantments/lore/items).');
        return;
    }
    const key = `${INV_SAVE_PREFIX}${player.id}:${saveName}`;
    if (key.length > 100) {
        player.sendMessage('§cError: Save name is too long to store.');
        return;
    }
    try {
        world.setDynamicProperty(key, json);
        const itemCount = container.length + Object.keys(equipment).length;
        player.sendMessage(`§aInventory saved as "${saveName}" (${itemCount} item${itemCount === 1 ? '' : 's'}).`);
    } catch (error) {
        console.error("Error: No se pudo guardar el inventario: " + error);
        player.sendMessage('§cError: Failed to save inventory.');
    }
}

function loadInventory(ev) {
    const player = ev.sourceEntity;
    if (!player || player.typeId !== 'minecraft:player') {
        console.error("Error: No se encontró el jugador que envió el evento.");
        return;
    }
    const args = (ev.message ?? '').trim().split(/\s+/).filter(Boolean);
    if (args.length < 1) {
        player.sendMessage('§cUsage: /scriptevent inventory:load <name>  OR  inventory:load <player> <name>');
        return;
    }
    rememberPlayerIdentity(player);
    // One argument = loading your own save. Two+ arguments = <player> <name>,
    // loading a save that belongs to someone else onto yourself.
    let ownerId, saveName;
    if (args.length === 1) {
        ownerId = player.id;
        saveName = args[0];
    } else {
        ownerId = resolvePlayerId(args[0]);
        saveName = args.slice(1).join(' ');
    }
    const raw = world.getDynamicProperty(`${INV_SAVE_PREFIX}${ownerId}:${saveName}`);
    if (typeof raw !== 'string') {
        player.sendMessage(`§cError: No save named "${saveName}" was found for that player.`);
        return;
    }
    let saveData;
    try {
        saveData = JSON.parse(raw);
    } catch (error) {
        player.sendMessage(`§cError: Saved data for "${saveName}" is corrupted.`);
        return;
    }
    const inventory = player.getComponent('minecraft:inventory')?.container;
    const equippable = player.getComponent('equippable');
    if (!inventory || !equippable) {
        console.error("Error: El jugador no tiene los componentes necesarios.");
        return;
    }
    // Loading replaces the current inventory/equipment entirely with the
    // saved snapshot, so slots that were empty at save time are cleared too.
    for (let i = 0; i < inventory.size; i++) {
        inventory.setItem(i, null);
    }
    EQUIPMENT_SLOTS.forEach(slot => equippable.setEquipment(fL(slot), null));
    (saveData.container ?? []).forEach(entry => {
        if (!Number.isFinite(entry.slot) || entry.slot < 0 || entry.slot >= inventory.size) return;
        try {
            inventory.setItem(entry.slot, deserializeItem(entry));
        } catch (error) {
            console.error(`Error: No se pudo restaurar el item en el slot ${entry.slot}: ${error}`);
        }
    });
    Object.entries(saveData.equipment ?? {}).forEach(([slot, entry]) => {
        if (!EQUIPMENT_SLOTS.includes(slot)) return;
        try {
            equippable.setEquipment(fL(slot), deserializeItem(entry));
        } catch (error) {
            console.error(`Error: No se pudo restaurar el equipo '${slot}': ${error}`);
        }
    });
    if (Number.isFinite(saveData.selectedSlot)) {
        try { player.selectedSlotIndex = saveData.selectedSlot; } catch (error) { /* ignore */ }
    }
    player.sendMessage(`§aInventory "${saveName}" loaded.`);
}

function listSaves(ev) {
    const player = ev.sourceEntity;
    if (!player || player.typeId !== 'minecraft:player') {
        console.error("Error: No se encontró el jugador que envió el evento.");
        return;
    }
    rememberPlayerIdentity(player);
    const args = (ev.message ?? '').trim().split(/\s+/).filter(Boolean);
    const ownerId = args.length ? resolvePlayerId(args[0]) : player.id;
    const prefix = `${INV_SAVE_PREFIX}${ownerId}:`;
    const names = world.getDynamicPropertyIds()
        .filter(id => id.startsWith(prefix))
        .map(id => id.slice(prefix.length));
    if (!names.length) {
        player.sendMessage(args.length ? `§eThat player has no saved inventories.` : '§eYou have no saved inventories.');
        return;
    }
    player.sendMessage(`§aSaved inventories (${names.length}): §f${names.join(', ')}`);
}

function deleteSave(ev) {
    const player = ev.sourceEntity;
    if (!player || player.typeId !== 'minecraft:player') {
        console.error("Error: No se encontró el jugador que envió el evento.");
        return;
    }
    // Deleting is intentionally restricted to your own saves even though
    // loading is open to everyone - there's no upside to letting players
    // destroy each other's saves, only downside.
    const saveName = (ev.message ?? '').trim();
    if (!saveName) {
        player.sendMessage('§cUsage: /scriptevent inventory:deletesave <name>');
        return;
    }
    rememberPlayerIdentity(player);
    const key = `${INV_SAVE_PREFIX}${player.id}:${saveName}`;
    if (world.getDynamicProperty(key) === undefined) {
        player.sendMessage(`§cError: No save named "${saveName}" was found.`);
        return;
    }
    world.setDynamicProperty(key, undefined);
    player.sendMessage(`§aDeleted saved inventory "${saveName}".`);
}