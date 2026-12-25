// Speaks a member's typed messages in their voice channel, using Lavalink's HTTP source.
import { createRequire } from 'module';
import { PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { botHasPermission } from '../../utils/permissionGuard.js';
import { getGuildMusicData } from './playerStore.js';

const require = createRequire(import.meta.url);
const { Track } = require('riffy');

// Flowery TTS voice: Sobhana, Malayalam (India)
const VOICE_ID = '4a7b9123-c9f7-53d1-99ae-34f305572781';
const MAX_CHARS = 180;

const sessions = new Map(); // guildId -> Map(userId -> text channel id)
const chains = new Map(); // guildId -> promise, so messages are handled in order
const ttsTracks = new WeakSet(); // tracks created by /speak

export function enableSpeak(guildId, userId, channelId) {
    if (!sessions.has(guildId)) sessions.set(guildId, new Map());
    sessions.get(guildId).set(userId, channelId);
}

export function disableSpeak(guildId, userId) {
    sessions.get(guildId)?.delete(userId);
    if (!sessions.get(guildId)?.size) sessions.delete(guildId);
}

export function isSpeakActive(guildId) {
    return sessions.has(guildId);
}

export function isTtsTrack(track) {
    return Boolean(track) && ttsTracks.has(track);
}

export async function handleSpeakMessage(message, client) {
    const guildId = message.guild.id;
    if (sessions.get(guildId)?.get(message.author.id) !== message.channel.id) return;
    if (message.content.startsWith('!') || message.content.startsWith('/')) return;

    const text = message.cleanContent
        .replace(/https?:\/\/\S+/g, '')
        .replace(/<a?:\w+:\d+>/g, '')
        .trim()
        .slice(0, MAX_CHARS);
    if (!text) return;

    const next = (chains.get(guildId) || Promise.resolve())
        .then(() => speak(message, client, text))
        .catch((error) => {
            logger.error(`TTS failed: ${error?.message || error}`);
            message.react('❌').catch(() => null);
        });
    chains.set(guildId, next);
    await next;
}

async function speak(message, client, text) {
    const guildId = message.guild.id;
    const channel = message.member?.voice?.channel;
    if (!channel || !client.riffy) {
        await message.react('🔇').catch(() => null);
        return;
    }
    if (!botHasPermission(channel, [PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) {
        throw new Error('Missing Connect or Speak permission');
    }

    let player = client.riffy.players.get(guildId);
    const musicActive = player && (
        (player.current && !isTtsTrack(player.current) && (player.playing || player.paused))
        || player.queue.some((track) => !isTtsTrack(track))
    );
    // Do not interrupt music, or pull the bot out of another voice channel.
    if (musicActive || (player && player.voiceChannel !== channel.id)) {
        await message.react('🎵').catch(() => null);
        return;
    }

    if (!player) {
        player = client.riffy.createConnection({
            guildId,
            voiceChannel: channel.id,
            textChannel: message.channel.id,
            deaf: true,
        });
    }

    // Riffy's resolve() would turn this into a YouTube search, so ask Lavalink directly.
    const identifier = `ftts://${encodeURIComponent(text)}?voice=${VOICE_ID}&translate=false`;
    const node = player.node;
    const result = await node.rest.makeRequest(
        'GET',
        `/${node.rest.version}/loadtracks?identifier=${encodeURIComponent(identifier)}`,
    );
    if (result?.loadType !== 'track') {
        throw new Error(`Lavalink could not load the speech audio (${result?.data?.message || result?.loadType})`);
    }
    const track = new Track(result.data, message.author, node);
    ttsTracks.add(track);

    if (player.loop && player.loop !== 'none') player.setLoop('none'); // never repeat speech
    track.info.requester = message.author;
    player.setVolume(getGuildMusicData(guildId).volume);
    player.queue.add(track);

    if (!player.playing && !player.paused) {
        if (!player.connected) await player.connection.resolve().catch(() => null);
        for (let i = 0; i < 24 && !player.connected; i += 1) {
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
        if (!player.connected) throw new Error('Could not connect to the voice channel');
        await player.play();
    }
}
