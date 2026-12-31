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
