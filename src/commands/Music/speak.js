import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { successEmbed } from '../../utils/embeds.js';
import { enableSpeak, disableSpeak } from '../../services/music/tts.js';

export default {
    slashOnly: true,
    category: 'Music',
    data: new SlashCommandBuilder()
        .setName('speak')
        .setDescription('Read your typed messages aloud in Malayalam')
        .addStringOption((opt) =>
            opt.setName('mode').setDescription('Turn speaking on or off').setRequired(true)
                .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' }),
        ),

    async execute(interaction) {
        const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        if (!deferred) {
            return;
        }

        const on = interaction.options.getString('mode') === 'on';
        if (on) {
            enableSpeak(interaction.guild.id, interaction.user.id, interaction.channel.id);
        } else {
            disableSpeak(interaction.guild.id, interaction.user.id);
        }

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed(
                on ? 'Speaking On' : 'Speaking Off',
                on
                    ? 'Join a voice channel and type here. I will read your messages in Malayalam.'
                    : 'I will no longer read your messages.',
            )],
        });
    },
};
