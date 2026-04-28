/**
 * File edit tool
 * Performs exact string replacements in files using Bun's native APIs
 */

export interface EditOptions {
  filePath: string;
  oldString: string;
  newString: string;
  replaceAll?: boolean;
}

export interface EditResult {
  path: string;
  replacements: number;
  changes: Array<{
    line: number;
    oldContent: string;
    newContent: string;
  }>;
}

export async function edit(options: EditOptions): Promise<EditResult> {
  const { filePath, oldString, newString, replaceAll = false } = options;

  const file = Bun.file(filePath);
  const exists = await file.exists();

  if (!exists) {
    throw new Error(`File not found: ${filePath}`);
  }

  const content = await file.text();

  const occurrences: number[] = [];
  let searchIndex = 0;

  while (true) {
    const idx = content.indexOf(oldString, searchIndex);
    if (idx === -1) break;
    occurrences.push(idx);
    searchIndex = idx + 1;
  }

  if (occurrences.length === 0) {
    throw new Error(`oldString not found in content`);
  }

  if (!replaceAll && occurrences.length > 1) {
    throw new Error(`Found multiple matches for oldString. Provide more surrounding lines in oldString to identify the correct match, or use replaceAll to change every instance.`);
  }

  const newContent = replaceAll
    ? content.split(oldString).join(newString)
    : content.slice(0, occurrences[0]) + newString + content.slice(occurrences[0] + oldString.length);

  const changes = occurrences.map((occurrenceIndex) => {
    const lineNum = content.slice(0, occurrenceIndex).split("\n").length;
    return {
      line: lineNum,
      oldContent: oldString.slice(0, 100),
      newContent: newString.slice(0, 100),
    };
  });

  await Bun.write(filePath, newContent);

  return {
    path: filePath,
    replacements: replaceAll ? occurrences.length : 1,
    changes,
  };
}
