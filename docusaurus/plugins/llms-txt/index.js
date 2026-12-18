// plugins/llms-txt/index.js
//
// Generates /llms.txt (https://llmstxt.org) on every build: a title, a summary and key facts from
// `introFile`, then one section per docs category with a link and a one-line description of every
// page, then the hand-written `extraSections`.
//
// The pages are read from the docs version served at /docs/ (the `lastVersion` of the docs preset,
// or the newest entry of versions.json), so every link points at a page of that version, in the
// order of the sidebar.
const path = require('path');
const fs = require('fs');

// Simple recursive file finder — no glob dependency needed
function findFiles(dir, extensions, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('_')) continue; // skip partials
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findFiles(fullPath, extensions, results);
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      results.push(fullPath);
    }
  }
  return results;
}

// Numeric prefix of a file or directory name: "12-native-token.md" → 12
function numberPrefix(segment) {
  const match = segment.match(/^(\d+)-/);
  return match ? Number(match[1]) : undefined;
}

// Strip leading numeric prefix: "12-native-token.md" → "native-token"
function stripPrefix(segment) {
  return segment.replace(/^\d+-/, '');
}

// Top-level `key: value` pairs of the front matter, and the content after it
function parseFrontMatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { data: {}, body: content };
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = line.match(/^([A-Za-z_][\w-]*):\s*(.*?)\s*$/);
    if (!pair) continue;
    data[pair[1]] = pair[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return { data, body: content.slice(match[0].length) };
}

// Read _category_.json from a directory, returns { label, position, description } or null
function readCategory(dir) {
  const catPath = path.join(dir, '_category_.json');
  if (!fs.existsSync(catPath)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(catPath, 'utf8'));
    return {
      label: data.label || path.basename(dir),
      position: data.position ?? 999,
      description: data.link?.description || '',
    };
  } catch {
    return null;
  }
}

// The docs version served at /docs/ and the directory its pages are read from
function resolveDocs(context, options) {
  if (options.docsDir) {
    return { version: options.version, docsDir: path.join(context.siteDir, options.docsDir) };
  }
  const classic = (context.siteConfig.presets || []).find(
    (preset) => Array.isArray(preset) && preset[0] === 'classic'
  );
  let version = classic?.[1]?.docs?.lastVersion;
  const versionsFile = path.join(context.siteDir, 'versions.json');
  if (!version && fs.existsSync(versionsFile)) {
    version = JSON.parse(fs.readFileSync(versionsFile, 'utf8'))[0];
  }
  if (!version || version === 'current') {
    return { version: undefined, docsDir: path.join(context.siteDir, 'docs') };
  }
  return { version, docsDir: path.join(context.siteDir, 'versioned_docs', `version-${version}`) };
}

// Title, URL, description and sidebar position of one page
function readPage(file, docsDir, siteUrl) {
  const { data, body } = parseFrontMatter(fs.readFileSync(file, 'utf8'));
  const relative = path.relative(docsDir, file).replace(/\\/g, '/');
  const segments = relative.replace(/\.mdx?$/, '').split('/').map(stripPrefix);
  if (segments[segments.length - 1] === 'index') segments.pop();

  // A `slug` replaces the URL: an absolute one ("/") from the docs root, a relative one
  // ("odra-solidity") the last segment.
  let urlPath;
  if (data.slug?.startsWith('/')) {
    urlPath = data.slug.replace(/^\/+|\/+$/g, '');
  } else {
    if (data.slug) segments[segments.length - 1] = data.slug;
    urlPath = segments.join('/');
  }

  const heading = body.match(/^#\s+(.+?)\s*$/m)?.[1];
  const title = data.title || heading || data.sidebar_label || urlPath;
  const fileName = path.basename(file);
  const position =
    data.sidebar_position !== undefined ? Number(data.sidebar_position) : numberPrefix(fileName);

  return {
    title,
    url: urlPath ? `${siteUrl}/docs/${urlPath}` : `${siteUrl}/docs/`,
    description: data.description || '',
    position: Number.isFinite(position) ? position : Infinity,
    fileName,
  };
}

// Sidebar order: by position, pages without one last, ties by file name
function bySidebarOrder(a, b) {
  if (a.position !== b.position) return a.position < b.position ? -1 : 1;
  return a.fileName.localeCompare(b.fileName);
}

// "- [title](url): description" (llms.txt list item), without a description that only repeats
// the title
function formatPage(page) {
  const description = page.description.trim().replace(/\.$/, '');
  const repeatsTitle =
    !description || page.title.toLowerCase().startsWith(description.toLowerCase());
  return `- [${page.title}](${page.url})${repeatsTitle ? '' : `: ${description}`}`;
}

module.exports = function llmsTxtPlugin(context, options) {
  return {
    name: 'llms-txt-plugin',
    async postBuild({ siteConfig, outDir }) {
      const { title, url, tagline } = siteConfig;
      const { version, docsDir } = resolveDocs(context, options);

      console.log(`Generating llms.txt for ${title} at ${url} from ${path.relative(context.siteDir, docsDir)}`);

      // Collect top-level files (not inside a subdirectory)
      const topLevelPages = findFiles(docsDir, ['.md', '.mdx'])
        .filter((f) => path.dirname(f) === docsDir)
        .map((f) => readPage(f, docsDir, url))
        .sort(bySidebarOrder);

      // Collect sections from subdirectories
      const sections = [];
      for (const entry of fs.readdirSync(docsDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
        const subDir = path.join(docsDir, entry.name);
        const category = readCategory(subDir);
        const pages = findFiles(subDir, ['.md', '.mdx'])
          .map((f) => readPage(f, docsDir, url))
          .sort(bySidebarOrder);
        if (pages.length === 0) continue;

        sections.push({
          label: category?.label || entry.name,
          position: category?.position ?? 999,
          description: category?.description || '',
          pages,
        });
      }

      // Sort sections by position
      sections.sort((a, b) => a.position - b.position);

      // Title, then the summary and key facts of `introFile` (or the tagline)
      let output = `# ${title}\n\n`;
      if (options.introFile) {
        const intro = fs.readFileSync(path.join(context.siteDir, options.introFile), 'utf8').trim();
        if (version && !intro.includes(version)) {
          console.warn(
            `[llms-txt] ${options.introFile} does not mention docs version ${version}: update its summary and key facts.`
          );
        }
        output += `${intro}\n`;
      } else {
        output += `> ${tagline || ''}\n`;
      }

      // Top-level files (if any), in a section of their own
      if (topLevelPages.length > 0) {
        output += `\n## ${options.topLevelLabel || 'Overview'}\n\n`;
        for (const page of topLevelPages) {
          output += formatPage(page) + '\n';
        }
      }

      // Sections
      for (const section of sections) {
        output += `\n## ${section.label}\n`;
        if (section.description) {
          output += `\n> ${section.description}\n`;
        }
        output += '\n';
        for (const page of section.pages) {
          output += formatPage(page) + '\n';
        }
      }

      // Extra, hand-written sections (e.g. links to the repositories and tooling
      // that live outside of this docs site)
      for (const section of options.extraSections || []) {
        output += `\n## ${section.label}\n`;
        if (section.description) {
          output += `\n> ${section.description}\n`;
        }
        output += '\n';
        for (const link of section.links) {
          output += `- [${link.title}](${link.url})${link.note ? `: ${link.note}` : ''}\n`;
        }
      }

      const outputFileName = options.outputFile || 'llms.txt';
      const staticDir = path.join(context.siteDir, 'static');

      // Write to static/ (persists in repo) and outDir (current build output)
      fs.writeFileSync(path.join(staticDir, outputFileName), output);
      fs.writeFileSync(path.join(outDir, outputFileName), output);

      const totalPages = topLevelPages.length + sections.reduce((sum, s) => sum + s.pages.length, 0);
      console.log(`✅ ${outputFileName} generated in static/ with ${totalPages} pages in ${sections.length} sections`);
    },
  };
};
