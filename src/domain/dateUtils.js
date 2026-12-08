function readIsoDate(value) {
  if (typeof value !== 'string') {
    return null;
  }

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const dateTimeMatch =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})?$/.exec(
      value,
    );
  const match = dateOnlyMatch || dateTimeMatch;

  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const calendarDate = new Date(0);
  calendarDate.setUTCHours(0, 0, 0, 0);
  calendarDate.setUTCFullYear(year, month - 1, day);

  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return null;
  }

  if (dateTimeMatch) {
    const hour = Number(dateTimeMatch[4]);
    const minute = Number(dateTimeMatch[5]);
    const second = dateTimeMatch[6] === undefined ? 0 : Number(dateTimeMatch[6]);

    if (hour > 23 || minute > 59 || second > 59 || !Number.isFinite(Date.parse(value))) {
      return null;
    }
  }

  return {
    day: value.slice(0, 10),
    isDateOnly: Boolean(dateOnlyMatch),
    timestamp: Date.parse(dateOnlyMatch ? `${value}T00:00:00.000Z` : value),
  };
}

export function isIsoDate(value) {
  return readIsoDate(value) !== null;
}

export function parseIsoDate(value) {
  const parsed = readIsoDate(value);
  if (!parsed) {
    return null;
  }

  return parsed;
}
