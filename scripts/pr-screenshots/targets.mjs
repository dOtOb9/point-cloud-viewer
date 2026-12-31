const SCREEN_PART = /^src\/(ui|plugins)\/.+\.tsx$/;
const STORY_SUFFIX = ".stories.tsx";
const NOT_A_PART = /\.(test|generated)\.tsx$/;

export function storyFileOf(partPath) {
  return partPath.replace(/\.tsx$/, STORY_SUFFIX);
}

function partOf(path) {
  return path.endsWith(STORY_SUFFIX) ? path.slice(0, -STORY_SUFFIX.length) + ".tsx" : path;
}

export function selectTargets(addedOrChangedFiles, fileExists) {
  const parts = addedOrChangedFiles.filter((path) => SCREEN_PART.test(path) && !NOT_A_PART.test(path)).map(partOf);
  const uniqueParts = [...new Set(parts)].sort();
  return {
    withStory: uniqueParts.filter((path) => fileExists(storyFileOf(path))),
    withoutStory: uniqueParts.filter((path) => !fileExists(storyFileOf(path))),
  };
}

function storiesOf(partPath, storybookIndex) {
  const importPath = `./${storyFileOf(partPath)}`;
  const stories = Object.values(storybookIndex.entries).filter((entry) => entry.type === "story" && entry.importPath === importPath);
  if (stories.length === 0) throw new Error(`Storybook found no story in ${storyFileOf(partPath)}. See "stories" in .storybook/main.ts`);
  return stories;
}

export function storyIdsOf(targets, storybookIndex) {
  return targets.withStory.flatMap((path) => storiesOf(path, storybookIndex).map((story) => story.id));
}

export function manifestOf(targets, storybookIndex) {
  const picturesOf = ({ id, name }) => ({ name, light: `${id}-light.png`, dark: `${id}-dark.png` });
  return {
    parts: targets.withStory.map((path) => ({ path, stories: storiesOf(path, storybookIndex).map(picturesOf) })),
    withoutStory: targets.withoutStory,
  };
}
