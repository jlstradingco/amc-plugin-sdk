export interface ChannelChoice {
  id: string
  name: string
}

const PLACEHOLDER_LABEL = 'Choose a channel'

function toOption(value: string, label: string): HTMLOptionElement {
  const option = document.createElement('option')
  option.value = value
  option.textContent = label
  return option
}

export function fillChannelMenu(select: HTMLSelectElement, channels: ChannelChoice[]): void {
  const chosen = select.value
  const stillShared = channels.some((channel) => channel.id === chosen)
  select.replaceChildren(
    toOption('', PLACEHOLDER_LABEL),
    ...channels.map((channel) => toOption(channel.id, channel.name))
  )
  select.value = stillShared ? chosen : ''
}
