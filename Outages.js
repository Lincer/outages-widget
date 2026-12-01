// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: blue; icon-glyph: bolt;
const fm =  FileManager.iCloud().isFileStoredIniCloud(module.filename)
    ? FileManager.iCloud()
    : FileManager.local();

// A comma-separated parameter can specify multiple queues, e.g. "3.1,5.2".
const queueParams = (args.widgetParameter ?? '1.1')
  .split(',')
  .map(value => value.trim())
  .filter(Boolean);
const widgetFamily = config.widgetFamily ?? 'small';
const queuesToShow = widgetFamily === 'medium' ? queueParams.slice(0, 2) : queueParams.slice(0, 1);

// Auto-update configuration
const scriptName = 'Outages';
const rawUrl = `https://raw.githubusercontent.com/Lincer/outages-widget/main/${scriptName}.js`;
const currentVersion = "1.8";

// Check for updates
async function checkForUpdates() {
  try {
    const req = new Request(rawUrl);
    req.timeoutInterval = 5;
    const updatedCode = await req.loadString();

    // Simple version check: look for currentVersion in the remote file
    const versionMatch = updatedCode.match(/const currentVersion = "([^"]+)"/);
    if (versionMatch && isNewerVersion(versionMatch[1], currentVersion)) {
      const scriptPath = fm.joinPath(fm.documentsDirectory(), `${scriptName}.js`);

      if (fm.isFileStoredIniCloud(scriptPath)) {
        await fm.downloadFileFromiCloud(scriptPath);
      }

      fm.writeString(scriptPath, updatedCode);

      Script.complete();
      return true;
    }
  } catch (e) {
    console.log('Update check failed: ' + e.message);
  }
  return false;
}

function isNewerVersion(candidate, current) {
  const candidateParts = candidate.split(".").map(Number);
  const currentParts = current.split(".").map(Number);
  const partCount = Math.max(candidateParts.length, currentParts.length);
  for (let index = 0; index < partCount; index++) {
    const candidatePart = candidateParts[index] || 0;
    const currentPart = currentParts[index] || 0;
    if (candidatePart !== currentPart) return candidatePart > currentPart;
  }
  return false;
}

// Run update check
await checkForUpdates();

// Get outage times
const apiURL = "https://outages-widget.netlify.app/.netlify/functions/getOutages";
const cachePath = fm.joinPath(fm.documentsDirectory(), `outages_cache.json`);
let outagesData = null;

function isValidOutagesData(data) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    typeof data.date !== 'string' ||
    !data.date ||
    !data.subqueues ||
    typeof data.subqueues !== 'object' ||
    Array.isArray(data.subqueues)
  ) {
    return false;
  }

  return Object.values(data.subqueues).every(queueTimes =>
    Array.isArray(queueTimes) && queueTimes.every(time => typeof time === 'string')
  );
}

try {
  const request = new Request(apiURL);
  request.timeoutInterval = 15;
  const responseData = await request.loadJSON();

  // cache only validated responses
  if (!isValidOutagesData(responseData)) {
    throw new Error('API returned invalid outage data');
  }

  // Validate each requested queue before using the response.
  if (!queuesToShow.every(param => {
    const queue = param.endsWith('є') ? param.slice(0, -1) : param;
    return Array.isArray(responseData.subqueues[queue]);
  })) throw new Error('API response is missing a requested queue');
  outagesData = responseData;
  fm.writeString(cachePath, JSON.stringify(outagesData));
} catch (e) {
  // if the update failed, take times from the cache
  try {
    if (fm.fileExists(cachePath)) {
      const cacheContent = JSON.parse(fm.readString(cachePath));
      if (queuesToShow.every(param => {
        const queue = param.endsWith('є') ? param.slice(0, -1) : param;
        return Array.isArray(cacheContent.subqueues[queue]);
      })) outagesData = cacheContent;
    }
  } catch (cacheError) {
    console.log('Outage cache unavailable: ' + cacheError.message);
  }
}

// Invert time slots if requested. An empty outage schedule means power is
// available for the full day.
function invertTimeStrings(timeStrings) {
  let inverted = [];
  let lastEnd = "00:00";

  timeStrings.forEach(slot => {
    const [start, end] = slot.split(" - ");
    if (start !== lastEnd) {
      inverted.push(`${lastEnd} - ${start}`);
    }
    lastEnd = end;
  });

  if (lastEnd !== "24:00") {
    inverted.push(`${lastEnd} - 24:00`);
  }
  return inverted;
}

// Pick the outage interval that is active now, then the next future interval.
function getVisibleOutages(slots, now = new Date()) {
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const parsed = slots.map((slot, index) => {
    const match = slot.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const start = Number(match[1]) * 60 + Number(match[2]);
    const end = Number(match[3]) * 60 + Number(match[4]);
    if (start < 0 || start >= 1440 || end <= start || end > 1440) return null;
    return { text: `${match[1].padStart(2, '0')}:${match[2]}–${match[3].padStart(2, '0')}:${match[4]}`, start, end, index };
  }).filter(Boolean).sort((a, b) => a.start - b.start || a.index - b.index);

  const visible = parsed.filter(item => item.end > currentMinutes);
  const current = visible.find(item => item.start <= currentMinutes && currentMinutes < item.end);
  const featured = current || visible[0] || null;
  const remaining = visible.filter(item => item !== featured);
  return { featured, items: [featured, ...remaining].filter(Boolean).slice(0, 4), isCurrent: Boolean(current) };
}

function makeLightbulbIcon(color, slashColor = null) {
  const context = new DrawContext();
  context.size = new Size(18, 18);
  context.opaque = false;
  context.setFillColor(color);
  context.setStrokeColor(color);
  context.setLineWidth(2);

  const bulb = new Path();
  bulb.move(new Point(9, 1.5));
  bulb.addCurve(new Point(14.5, 7.5), new Point(14.5, 2.5), new Point(15, 5));
  bulb.addCurve(new Point(12, 11.8), new Point(14, 10), new Point(13, 11));
  bulb.addLine(new Point(11.5, 12.8));
  bulb.addLine(new Point(6.5, 12.8));
  bulb.addLine(new Point(6, 11.8));
  bulb.addCurve(new Point(3.5, 7.5), new Point(4, 10), new Point(3.5, 9));
  bulb.addCurve(new Point(9, 1.5), new Point(3, 3), new Point(4, 1.5));
  bulb.closeSubpath();
  context.addPath(bulb);
  context.fillPath();

  // Keep the base the same color as the bulb so both states share one silhouette.
  context.setFillColor(color);
  const base = new Path();
  base.move(new Point(6.5, 12.2));
  base.addLine(new Point(11.5, 12.2));
  base.addLine(new Point(10.8, 16.2));
  base.addLine(new Point(7.2, 16.2));
  base.closeSubpath();
  context.addPath(base);
  context.fillPath();

  if (slashColor) {
    const slash = new Path();
    slash.move(new Point(2, 16));
    slash.addLine(new Point(16, 2));
    context.setStrokeColor(slashColor);
    context.setLineWidth(2.5);
    context.addPath(slash);
    context.strokePath();
  }
  return context.getImage();
}

// Widget layout
// Keep the original blue palette and use a softly lighter blue for emphasis.
function createGradientBackground(widget, colors) {
  const gradient = new LinearGradient();
  gradient.colors = colors;
  gradient.locations = [0, 1];
  widget.backgroundGradient = gradient;
}

function renderQueueColumn(column, queueParam, compact) {
  const isInversed = queueParam.endsWith('є');
  const queueNumber = isInversed ? queueParam.slice(0, -1) : queueParam;
  const queueTimes = outagesData?.subqueues?.[queueNumber];
  const header = column.addStack();
  header.centerAlignContent();
  const icon = header.addImage(SFSymbol.named('bolt.fill').image);
  icon.imageSize = new Size(compact ? 15 : 19, compact ? 15 : 19);
  icon.tintColor = isInversed ? Color.green() : Color.red();
  header.addSpacer(4);
  const title = header.addText(outagesData ? `${queueNumber} на ${outagesData.date}` : queueNumber);
  title.textColor = new Color('#e4e3df');
  title.font = Font.boldSystemFont(compact ? 11 : 14);
  title.minimumScaleFactor = 0.7;
  title.lineLimit = 1;
  column.addSpacer(6);

  if (!outagesData || !Array.isArray(queueTimes)) {
    const error = column.addText('Не вдалося оновити дані');
    error.textColor = new Color('#ffe0b2');
    error.font = Font.boldSystemFont(compact ? 11 : 15);
    error.minimumScaleFactor = 0.7;
    error.centerAlignText();
    return;
  }

  const slots = isInversed ? invertTimeStrings(queueTimes) : queueTimes;
  if (slots.length === 0) {
    const empty = column.addText('Запланованих відключень немає');
    empty.textColor = new Color('#e4e3df');
    empty.font = Font.regularSystemFont(compact ? 11 : 16);
    empty.minimumScaleFactor = 0.7;
    empty.centerAlignText();
    return;
  }

  const schedule = getVisibleOutages(slots);
  if (!schedule.featured) {
    const done = column.addText('Відключень більше немає');
    done.textColor = new Color('#e4e3df');
    done.font = Font.regularSystemFont(compact ? 11 : 14);
    done.minimumScaleFactor = 0.7;
    done.centerAlignText();
    return;
  }

  const featuredCard = column.addStack();
  featuredCard.layoutVertically();
  featuredCard.backgroundColor = schedule.isCurrent
    ? (isInversed ? new Color('#596d6d') : new Color('#69665f'))
    : new Color('#4a6d98');
  featuredCard.cornerRadius = 10;
  featuredCard.setPadding(5, compact ? 4 : 7, 5, compact ? 4 : 7);
  const featuredLabelRow = featuredCard.addStack();
  featuredLabelRow.centerAlignContent();
  const currentSlot = schedule.isCurrent;
  const customIcon = currentSlot && !isInversed;
  const featuredImage = customIcon
    ? makeLightbulbIcon(new Color('#f0c078'), new Color('#e34646'))
    : SFSymbol.named(currentSlot ? 'lightbulb.fill' : 'clock').image;
  const featuredIcon = featuredLabelRow.addImage(featuredImage);
  featuredIcon.imageSize = new Size(compact ? 10 : 12, compact ? 10 : 12);
  if (!customIcon) featuredIcon.tintColor = currentSlot
    ? new Color('#b8dfa7')
    : new Color('#d9e4f1');
  featuredLabelRow.addSpacer(3);
  const label = featuredLabelRow.addText(isInversed
    ? (currentSlot ? 'ПОТОЧНЕ ПІДКЛЮЧЕННЯ' : 'НАСТУПНЕ ПІДКЛЮЧЕННЯ')
    : (currentSlot ? 'ПОТОЧНЕ ВІДКЛЮЧЕННЯ' : 'НАСТУПНЕ ВІДКЛЮЧЕННЯ'));
  label.textColor = new Color('#e4e3df');
  label.font = Font.semiboldSystemFont(compact ? 8 : 10);
  label.minimumScaleFactor = 0.65;
  label.lineLimit = 1;
  featuredCard.addSpacer(2);
  const featuredTime = featuredCard.addText(schedule.featured.text);
  featuredTime.textColor = new Color('#f4f3ef');
  featuredTime.font = Font.boldSystemFont(compact ? 14 : 19);
  featuredTime.minimumScaleFactor = 0.7;
  featuredTime.lineLimit = 1;
  column.addSpacer(4);

  const otherItems = schedule.items.filter(item => item !== schedule.featured);
  otherItems.forEach((item, index) => {
    const row = column.addStack();
    row.addSpacer(compact ? 2 : 12);
    const text = row.addText(item.text);
    text.textColor = new Color('#e4e3df');
    text.font = Font.mediumSystemFont(compact ? 11 : 15);
    text.minimumScaleFactor = 0.7;
    text.lineLimit = 1;
    if (index < otherItems.length - 1) column.addSpacer(4);
  });
}

const widget = new ListWidget();
widget.url = 'https://hoe.com.ua/page/pogodinni-vidkljuchennja';
createGradientBackground(widget, [new Color('#2e5387'), new Color('#395a81')]);
widget.setPadding(14, 11, 9, 11);

if (widgetFamily === 'medium') {
  const row = widget.addStack();
  row.topAlignContent();
  const left = row.addStack();
  left.layoutVertically();
  left.size = new Size(160, 0);
  renderQueueColumn(left, queuesToShow[0], false);
  if (queuesToShow.length > 1) {
    row.addSpacer(8);
    const right = row.addStack();
    right.layoutVertically();
    right.size = new Size(160, 0);
    renderQueueColumn(right, queuesToShow[1], false);
  }
  if (queuesToShow.length < 2) {
    // Expand the one-column row so it stays at the leading edge.
    row.addSpacer(null);
  }
} else {
  renderQueueColumn(widget, queuesToShow[0] ?? '1.1', false);
}
widget.addSpacer();

Script.setWidget(widget);
if (config.runsInApp) {
  if (widgetFamily === 'medium') widget.presentMedium();
  else widget.presentSmall();
}
Script.complete();
