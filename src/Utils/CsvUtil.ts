const SEPARATOR = ";";
const QUOTE = "\"";

export class CsvUtil {
  static async* readRecords(lines: AsyncIterable<string>): AsyncGenerator<Record<string, string>> {
    // Why: a file's first line names its columns; each following line is read as a record keyed by those names, so a column is found by name, not by position.
    let header: string[] | undefined;
    for await (const line of lines) {
      const cells = line.split(SEPARATOR);
      if (header === undefined) {
        header = cells.map((cell) => cell.trim());
        continue;
      }
      const columnToCell: Record<string, string> = {};
      header.forEach((name, index) => {
        columnToCell[name] = (cells[index] ?? "").trim();
      });
      yield columnToCell;
    }
  }

  static async* readQuotedRecords(lines: AsyncIterable<string>): AsyncGenerator<Record<string, string>> {
    // Why: some files quote their text fields, and a quoted field may hold the separator; this reader keeps such a field whole.
    let header: string[] | undefined;
    for await (const line of lines) {
      const cells = CsvUtil.splitQuotedLine(line);
      if (header === undefined) {
        header = cells.map((cell) => cell.trim());
        continue;
      }
      const columnToCell: Record<string, string> = {};
      header.forEach((name, index) => {
        columnToCell[name] = (cells[index] ?? "").trim();
      });
      yield columnToCell;
    }
  }

  static splitQuotedLine(line: string): string[] {
    const cells: string[] = [];
    let current = "";
    let isQuoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const char = line.charAt(index);
      if (isQuoted) {
        if (char !== QUOTE) {
          current += char;
        } else if (line.charAt(index + 1) === QUOTE) {
          // Why: two quote marks inside a quoted field are one quote mark.
          current += QUOTE;
          index += 1;
        } else {
          isQuoted = false;
        }
      } else if (char === QUOTE) {
        isQuoted = true;
      } else if (char === SEPARATOR) {
        cells.push(current);
        current = "";
      } else {
        current += char;
      }
    }
    if (isQuoted) {
      // Why: a record that spans lines is not read by this line reader; a wrong cell would be written otherwise.
      throw new Error("a quoted field runs past the end of its line; the file layout changed, so no row was written");
    }
    cells.push(current);
    return cells;
  }

  static readNumber(text: string | undefined): number | null {
    if (text === undefined || text.trim() === "") {
      return null;
    }
    const value = Number(text);
    if (!Number.isFinite(value)) {
      throw new Error(`the response format changed: ${text} is not a number; no row was written`);
    }
    return value;
  }

  static readText(text: string | undefined): string | null {
    return text === undefined || text.trim() === "" ? null : text.trim();
  }
}
