// The introduction: goes through the app one part at a time, points at each part and says what it does and how to use it.
import { $, desktop, go, showBars, tabs } from './app.js';
import { set } from './pages.js';

// Each part: what it does, how to use it, and optionally more places on the same page to point at.
const PARTS = {
  today: ['Today', 'Your starting page. It shows what is running, what finished, your numbers, your goals and your ideas in one place.', 'Look here first. Type a goal such as 10,000 followers, and Aether tells you when you reach it. Turn on “Think ahead” for reminders, a brief of your day and draft replies.'],
  build: ['Build', 'Your canvas. Claude, Codex and normal terminals sit here side by side, and each one is a tab.', 'Drag a tab by its title to move it, pull any edge or corner to resize it, and scroll on the background to move around.', [
    ['.launch', 'Open something', 'Shell is a normal terminal. Claude and Codex are the AIs that write code for you, with your own account. If one is not connected yet, its button helps you connect it.', 'They open in the workspace you chose below. Make one for each thing you work on with “+ New workspace”.'],
    ['.look', 'Terminal or Aether', 'Terminal shows Claude and Codex the way they normally look. Aether shows the same thing as a chat you can make your own.', 'Choose one before you open a tab. In an Aether tab, the plus attaches files, / lists your skills and @ finds a file. Press Customize for its theme, colors, background, buttons, quick prompts, and how the AI behaves.'],
    ['#talk', 'Just ask', 'Tell Claude what you want and it starts working. The list on the right chooses who gets the message.', 'Try: “Make me a website for my game”.'],
  ]],
  calendar: ['Calendar', 'Your own calendar: Apple, Google, Outlook or any other. Deadlines of your deals are on it too, and the voice tells you ten minutes before something starts.', 'Connect it once. Then click a free hour, drag an idea onto it, or ask your AI: lunch with Sam on Friday at 1.'],
  agents: ['Skills', 'Instructions that teach Claude and Codex one job each, sorted in groups. A bigger slice means more skills.', 'Choose a group, choose a skill and say what it should do. Marketplaces has skills from others, and Sync shows the ones in Claude, Codex and your own folders.'],
  memory: ['Memory', 'What your AI remembers about you between chats, as plain notes that you can read, change and delete.', 'Switch it on, then tell Claude or Codex what matters to you. The notes can also live in Obsidian.'],
  projects: ['Projects', 'Everything you are making, from the first idea to live. Each card shows the next step and how far you are.', 'Add a project, open its card and choose its folder. “Jump back in” then opens it in Build with Claude ready.'],
  socials: ['Socials', 'Followers and views for all your channels, with a daily chart.', 'Add your accounts. YouTube updates by itself after you add a free key under Customize. Type in the others now and then.'],
  games: ['Games', 'Players, visits and money for the games you make on Roblox, Fortnite, VRChat and more.', 'Every game is already there. Paste the link or code of your own and press Connect. A card says which numbers update by themselves.'],
  deals: ['Brand Deals', 'Every sponsor, from the first talk to the payment.', 'Add a deal and change its stage as it moves along. Paid deals count as income in Money. “Sources” brings in deals and an outreach log from Notion, a Google Sheet, a file or an API.'],
  money: ['Money', 'What comes in, what goes out and what is left, month by month.', 'Add income and costs. Tick “every month” for subscriptions.'],
  computers: ['Computers', 'How busy this computer is, and your other computers if you use Tailscale.', 'Nothing to set up. With Tailscale you can open a terminal on another computer from here.'],
  usage: ['Usage', 'How much you use Claude and Codex, and what that would cost at normal prices.', 'It reads the logs on this computer. Point at the chart to see one day. The ring at the bottom of the sidebar shows how much of your plan is used.'],
};
const steps = () => [
  { title: 'Welcome to Aether OS', what: 'One place to build with AI and to keep track of everything you make.', how: 'This tour shows each part and how to use it. It takes about two minutes, and you can stop at any time.', logo: true },
  ...tabs().filter((t) => PARTS[t]).flatMap((t) => {
    const [title, what, how, more = []] = PARTS[t];
    return [{ page: t, at: `nav [data-go="${t}"]`, title, what, how }, ...more.map(([at, title, what, how]) => ({ page: t, at, title, what, how }))];
  }),
  { at: '#newTab', title: 'Your own sections', what: 'Everything in this sidebar is a section. Make one out of widgets: numbers, graphs, lists, notes, an AI chat and more. A widget can show your own numbers or anything from Notion, a Google Sheet, a CSV file or an API.', how: 'Choose “New section…”, then drag widgets in and pull their corner to resize them. Or say what you want, such as “a section that turns my scripts into speech with ElevenLabs”.' },
  { page: 'today', at: '#plus', title: 'Change any section', what: 'This plus is in every section except Build. It changes the one you are looking at, also the ones that came with Aether.', how: 'Describe the change, or choose “Edit by hand” to add, move and resize things. You can always go back to the original.' },
  { at: '#jot', title: 'New idea', what: 'Catches an idea before you forget it, from anywhere in the app.', how: `Choose it${desktop ? ' or press ⌘I' : ''}, type, done. Your ideas wait in Today and Projects.` },
  { page: 'settings', at: 'nav [data-go="settings"]', title: 'Customize', what: 'Make it yours: background, blur, your own photos, which sections you see, connections, and the voice that tells you when work is finished.', how: 'Everything here can be changed at any time. This tour is here too, if you want to see it again.' },
  { page: 'today', title: 'You are ready', what: 'A good first step is to open Build and ask Claude for something small.', how: '', logo: true, last: true },
];

export function tour() {
  if ($('dialog')) return;
  const all = steps(), d = document.createElement('dialog'), light = document.createElement('div');
  let n = 0, target = null;
  d.className = 'tour';
  light.className = 'light';
  showBars();
  const put = () => {
    const box = target?.getBoundingClientRect(), W = innerWidth, H = innerHeight, w = d.offsetWidth, h = d.offsetHeight, gap = 18;
    light.style.cssText = box ? `left:${box.left - 5}px;top:${box.top - 5}px;width:${box.width + 10}px;height:${box.height + 10}px` : `left:${W / 2}px;top:${H / 2}px;width:0;height:0`;
    let [x, y] = [(W - w) / 2, (H - h) / 2];
    if (box) {
      const right = box.right + gap + w < W;
      x = right ? box.right + gap : Math.min(W - w - 12, Math.max(12, box.left + box.width / 2 - w / 2));
      y = right ? box.top - 12 : box.top - h - gap > 12 ? box.top - h - gap : box.bottom + gap;
    }
    Object.assign(d.style, { left: `${x}px`, top: `${Math.max(12, Math.min(H - h - 12, y))}px` });
  };
  const draw = () => {
    const s = all[n];
    if (s.page && location.hash !== `#${s.page}`) go(s.page);
    target = s.at ? $(s.at) : null;
    target?.scrollIntoView({ block: 'nearest' });
    d.innerHTML = `${s.logo ? '<img src="logo.png" alt="" width="76" height="76">' : ''}<h1 id="tourTitle">${s.title}</h1><p>${s.what}</p>${s.how ? `<p class="how">${s.how}</p>` : ''}
      <div class="progress" role="img" aria-label="Step ${n + 1} of ${all.length}"><i style="width:${(n + 1) / all.length * 100}%"></i></div>
      <div class="row">${s.last ? '' : '<button data-do="end">Skip</button>'}<button data-do="back" class="push" ${n ? '' : 'hidden'}>Back</button><button data-do="${s.last ? 'build' : 'next'}" class="btn ${n ? '' : 'push'}" autofocus>${n ? s.last ? 'Open Build' : 'Next' : 'Show me around'}</button></div>`;
    d.classList.toggle('center', !target);
    d.append(light);
    put();
    $('.btn', d).focus();
  };
  const move = (by) => { const to = n + by; if (all[to]) { n = to; draw(); } };
  d.setAttribute('aria-labelledby', 'tourTitle');
  d.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'next') move(1);
    if (what === 'back') move(-1);
    if (what === 'end' || what === 'build') d.close();
    if (what === 'build') go('build');
  };
  d.onkeydown = (e) => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (by) { e.preventDefault(); move(by); } };
  d.onclose = () => { d.remove(); removeEventListener('resize', put); set({ tour: true }).catch(() => {}); };
  addEventListener('resize', put);
  document.body.append(d);
  d.showModal();
  draw();
}
