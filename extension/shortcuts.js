chrome.commands.onCommand.addListener(command => {
  if (command === 'open-workspace') chrome.tabs.create({ url: chrome.runtime.getURL('workspace.html') });
});
