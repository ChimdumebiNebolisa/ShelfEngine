import { ChevronDown } from 'lucide-react';
import { inExtension } from '../db';
import { useScope } from '../scope';
import Dialog from './Dialog';

function Guide({ title, description, steps }: { title: string; description: string; steps: string[] }) {
  return <details>
    <summary><span>{title}<small>{description}</small></span><ChevronDown /></summary>
    <ol>{steps.map(step => <li key={step}>{step}</li>)}</ol>
  </details>;
}

export default function Help({ close }: { close: () => void }) {
  const { isSample } = useScope();
  return <Dialog title="Getting started" close={close}>
    <div className="guides">
      <Guide title="Find saved links" description="Search your library." steps={[
        inExtension ? 'Use Import & backup for a file, or Import Chrome bookmarks for a snapshot. Temporary permission ends before preview. Confirm only after reviewing.' :
          'Start with your own bookmarks. ' + (isSample ? 'Switch to My library below the search box. ' : '') + 'Open the sidebar or navigation, choose Import & backup and preview your browser’s HTML export before confirming.',
        isSample ? 'Choose Local search and enter a title, site or related term.' : 'Enter a title, site or related term in the search box.',
        'Choose Search. It checks saved bookmark information, not the full contents of webpages.',
      ]} />
      <Guide title="Organize bookmarks" description="Select links and create a shelf." steps={[
        'Select links and choose Add to shelf.',
        'Name the shelf and check each link and its position.',
        'Choose Create shelf to confirm. Your original bookmarks stay in place. Use Undo last change on the shelf to reverse the latest change.',
      ]} />
      {isSample && <Guide title="Ask the agent" description="Find and refine relevant sample bookmarks." steps={[
        'In the Sample library, choose Ask sample agent. Opening the mode sends nothing.',
        'Enter a sample-only question. Read what will be shared, including earlier prompts. Leave out personal details.',
        'Choose Ask agent to send it off device to ShelfEngine’s MiniLM. Try “Only links from www.w3.org” or “Only two links” to narrow these results. Counts run from 1 to 10.',
        'Wording can be misunderstood. Check the sources before saving. For an exact site use Local search → Filters → Domain. If the agent is unavailable, look for the local fallback notice.',
      ]} />}
      <Guide title="Plan your reading" description="Arrange links into a reading list." steps={[
        'Select up to 12 links and choose Plan selected links.',
        'Edit the goal and reorder the links. You can use title rules and manual ordering, or try optional on-device AI in supported browsers.',
        'Choose Review reading list. Check the order and choose Create shelf only if you want to save it.',
      ]} />
      {isSample && <Guide title="Explore public agents" description="Discover external resources." steps={[
        'In the Sample library, choose Find public agents and select a public topic.',
        'Choose Review lookup. Check the recipient, tool and data to be sent.',
        'Choose Allow once & search only if you agree. Saving requires separate approval.',
      ]} />}
      <section>
        <h3>About ShelfEngine</h3>
        <p>ShelfEngine is a bookmark workspace that helps you rediscover, organize, and connect the links you save online. {inExtension
          ? 'The extension provides local bookmark search, shelves and reading lists, with optional on-device planning assistance on supported Chrome browsers.'
          : 'It combines on-device bookmark search, shelves, and reading lists with optional AI assistance for planning and separate agent assistance in the public sample library.'}</p>
      </section>
    </div>
  </Dialog>;
}
