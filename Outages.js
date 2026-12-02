// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: blue; icon-glyph: bolt;
const fm =  FileManager.iCloud().isFileStoredIniCloud(module.filename)
    ? FileManager.iCloud()
    : FileManager.local();

// Get the subqueue number from the widget parameter, default is 1.1
const subqueueParam = args.widgetParameter ?? '1.1';
const isInversed = subqueueParam.endsWith('є');
const subqueueNumber = isInversed ? subqueueParam.slice(0, -1) : subqueueParam;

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
let timeStrings = [];
let outagesDate = '';
let hasOutageData = false;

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

  const queueTimes = data.subqueues[subqueueNumber];
  return Array.isArray(queueTimes) && queueTimes.every(time => typeof time === 'string');
}

async function ensureFileDownloaded(filePath) {
  if (fm.fileExists(filePath) && fm.isFileStoredIniCloud(filePath)) {
    await fm.downloadFileFromiCloud(filePath);
  }
}

try {
  const request = new Request(apiURL);
  request.timeoutInterval = 15;
  const outagesData = await request.loadJSON();

  // cache only validated responses
  if (!isValidOutagesData(outagesData)) {
    throw new Error('API returned invalid outage data');
  }
  await ensureFileDownloaded(cachePath);
  fm.writeString(cachePath, JSON.stringify(outagesData));

  outagesDate = outagesData.date;
  timeStrings = outagesData.subqueues[subqueueNumber];
  hasOutageData = true;
} catch (e) {
  // if the update failed, take times from the cache
  try {
    if (fm.fileExists(cachePath)) {
      await ensureFileDownloaded(cachePath);
      const cacheContent = JSON.parse(fm.readString(cachePath));
      if (!isValidOutagesData(cacheContent)) {
        throw new Error('Cached outage data is invalid');
      }
      outagesDate = cacheContent.date;
      timeStrings = cacheContent.subqueues[subqueueNumber];
      hasOutageData = true;
    }
  } catch (cacheError) {
    console.log('Outage cache unavailable: ' + cacheError.message);
  }
}

// Invert time slots if requested. An empty outage schedule means power is
// available for the full day.
if (isInversed) {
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
  timeStrings = inverted;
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

function makeInterruptedBulbIcon(color, slashColor) {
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

  // A darker, tapered screw base keeps the bulb silhouette recognizable.
  context.setFillColor(new Color("#d99c4b"));
  const base = new Path();
  base.move(new Point(6.5, 12.2));
  base.addLine(new Point(11.5, 12.2));
  base.addLine(new Point(10.8, 16.2));
  base.addLine(new Point(7.2, 16.2));
  base.closeSubpath();
  context.addPath(base);
  context.fillPath();

  const threads = new Path();
  threads.move(new Point(6.9, 13.3));
  threads.addLine(new Point(11.1, 13.3));
  threads.move(new Point(7.1, 14.5));
  threads.addLine(new Point(10.9, 14.5));
  threads.move(new Point(7.3, 15.7));
  threads.addLine(new Point(10.7, 15.7));
  context.setStrokeColor(new Color("#ffe6bb"));
  context.setLineWidth(1);
  context.addPath(threads);
  context.strokePath();

  const slash = new Path();
  slash.move(new Point(2, 16));
  slash.addLine(new Point(16, 2));
  context.setStrokeColor(slashColor);
  context.setLineWidth(2.5);
  context.addPath(slash);
  context.strokePath();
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

// create widget
const widget = new ListWidget();
widget.url = "https://hoe.com.ua/page/pogodinni-vidkljuchennja";
const BACKGROUND_COLOR = [new Color("#2e5387"), new Color("#395a81")];
createGradientBackground(widget, BACKGROUND_COLOR);
widget.setPadding(14, 11, 9, 11);

// header row
const headerRow = widget.addStack();
headerRow.centerAlignContent();

// header icon
const symbol = SFSymbol.named("bolt.fill")
const image = symbol.image
const img = headerRow.addImage(image)
img.imageSize = new Size(19, 19)
img.tintColor = isInversed ? Color.green() : Color.red();

headerRow.addSpacer(5);

// header text
const headerText = headerRow.addText(
  outagesDate ? `${subqueueNumber} на ${outagesDate}` : subqueueNumber
);
headerText.textColor = new Color("#e4e3df");
headerText.font = Font.boldSystemFont(14);
headerText.leftAlignText();

widget.addSpacer(6);

// wasn't able to fetch data, and cache expired/non-existant
if (!hasOutageData) {
  const errorText = widget.addText("Не вдалося оновити дані");
  errorText.textColor = new Color("#ffe0b2");
  errorText.font = Font.boldSystemFont(15);
  errorText.centerAlignText();

  widget.addSpacer();

  // Refresh button
  const refreshRow = widget.addStack();
  refreshRow.addSpacer();
  const refreshStack = refreshRow.addStack();
  refreshStack.centerAlignContent();
  refreshStack.backgroundColor = new Color("#4a6d98");
  refreshStack.cornerRadius = 16;
  refreshStack.setPadding(6, 12, 7, 12);
  const refreshIcon = refreshStack.addImage(SFSymbol.named("arrow.clockwise").image);
  refreshIcon.imageSize = new Size(13, 13);
  refreshIcon.tintColor = new Color("#ffffff");
  refreshStack.addSpacer(5);
  const refreshLabel = refreshStack.addText("Оновити");
  refreshLabel.textColor = new Color("#ffffff");
  refreshLabel.font = Font.semiboldSystemFont(15);
  refreshStack.setAction("Оновити", { id: "refresh" });
  refreshRow.addSpacer();
}

// no planned outages
else if (timeStrings.length < 1) {
  const nameText = widget.addText(isInversed
    ? "Періодів підключення немає"
    : "Заплановані відключення відсутні");
  nameText.textColor = new Color("#e4e3df");
  nameText.font = Font.regularSystemFont(16);
  nameText.centerAlignText();
}
// have the planned outages
else {
  const schedule = getVisibleOutages(timeStrings);

  if (schedule.items.length === 0) {
    const doneText = widget.addText(isInversed
      ? "Періодів підключення більше немає"
      : "Відключень більше немає");
    doneText.textColor = new Color("#e4e3df");
    doneText.font = Font.regularSystemFont(14);
    doneText.centerAlignText();
  } else {
    if (schedule.featured) {
      const featuredCard = widget.addStack();
      featuredCard.layoutVertically();
      featuredCard.backgroundColor = schedule.isCurrent
        ? (isInversed ? new Color("#596d6d") : new Color("#69665f"))
        : new Color("#4a6d98");
      featuredCard.cornerRadius = 10;
      featuredCard.setPadding(5, 7, 5, 7);

      const featuredLabelRow = featuredCard.addStack();
      featuredLabelRow.centerAlignContent();
      const currentSlot = schedule.isCurrent;
      const hasCustomCurrentIcon = currentSlot && !isInversed;
      const featuredIconImage = currentSlot && !isInversed
        ? makeInterruptedBulbIcon(new Color("#f0c078"), new Color("#e34646"))
        : SFSymbol.named(currentSlot ? (isInversed ? "lightbulb.fill" : "bolt.fill") : "clock").image;
      const featuredIcon = featuredLabelRow.addImage(featuredIconImage);
      featuredIcon.imageSize = hasCustomCurrentIcon ? new Size(15, 15) : new Size(12, 12);
      if (!hasCustomCurrentIcon) {
        featuredIcon.tintColor = currentSlot
          ? (isInversed ? new Color("#b8dfa7") : new Color("#f0c078"))
          : new Color("#d9e4f1");
      }
      featuredLabelRow.addSpacer(4);

      const featuredLabel = featuredLabelRow.addText(isInversed
        ? (currentSlot ? "ПОТОЧНЕ ПІДКЛЮЧЕННЯ" : "НАСТУПНЕ ПІДКЛЮЧЕННЯ")
        : (currentSlot ? "ПОТОЧНЕ ВІДКЛЮЧЕННЯ" : "НАСТУПНЕ ВІДКЛЮЧЕННЯ"));
      featuredLabel.textColor = new Color("#e4e3df");
      featuredLabel.font = Font.semiboldSystemFont(10);
      featuredLabel.minimumScaleFactor = 0.75;
      featuredLabel.lineLimit = 1;

      featuredCard.addSpacer(2);
      const featuredTime = featuredCard.addText(schedule.featured.text);
      featuredTime.textColor = new Color("#f4f3ef");
      featuredTime.font = Font.boldSystemFont(19);
      featuredTime.minimumScaleFactor = 0.8;
      featuredTime.lineLimit = 1;
      widget.addSpacer(4);
    }

    const otherItems = schedule.featured
      ? schedule.items.filter(item => item !== schedule.featured)
      : schedule.items;
    otherItems.forEach((item, index) => {
      const timeRow = widget.addStack();
      timeRow.addSpacer(12);
      const timeText = timeRow.addText(item.text);
      timeText.textColor = new Color("#e4e3df");
      timeText.font = Font.mediumSystemFont(15);
      timeText.minimumScaleFactor = 0.85;
      timeText.lineLimit = 1;
      if (index < otherItems.length - 1) widget.addSpacer(4);
    });
  }

  // Consume any remaining height after the schedule so the content stays at the top.
  widget.addSpacer();
}

Script.setWidget(widget);
widget.presentSmall();
Script.complete();
