/**
 * CoinCrew shared capture samples receiver.
 *
 * Receives masked, anonymous notification samples POSTed from the CoinCrew Cloudflare Worker and
 * appends new rows to the "Samples" sheet of the active Google Sheet (de-duplicating by id).
 *
 * For setup and deployment details, see docs/setup.md section 4.11.
 */

function doPost(e) {
  var body;
  try {
    body = (e && e.postData && e.postData.contents) ? JSON.parse(e.postData.contents) : null;
  } catch (err) {
    return jsonOutput({ ok: false });
  }

  var token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!body || body.token !== token) {
    return jsonOutput({ ok: false });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);

  var added = 0;
  try {
    var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = spreadsheet.getSheetByName('Samples') || spreadsheet.insertSheet('Samples');
    var headers = ['id', 'createdAt', 'source', 'fingerprint', 'reason', 'correctedFields', 'maskedText'];

    if (sheet.getLastRow() === 0) {
      sheet.appendRow(headers);
    }

    var existingIds = {};
    var idValues = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues();
    for (var i = 0; i < idValues.length; i++) {
      existingIds[String(idValues[i][0])] = true;
    }

    var rows = Array.isArray(body.rows) ? body.rows : [];
    for (var j = 0; j < rows.length; j++) {
      var r = rows[j];
      if (r && r.id != null && r.id !== '' && !existingIds[String(r.id)]) {
        sheet.appendRow([
          safeCell(r.id),
          safeCell(r.createdAt),
          safeCell(r.source),
          safeCell(r.fingerprint),
          safeCell(r.reason),
          safeCell(Array.isArray(r.correctedFields) ? r.correctedFields.join(', ') : r.correctedFields),
          safeCell(r.maskedText)
        ]);
        existingIds[String(r.id)] = true;
        added++;
      }
    }
  } finally {
    lock.releaseLock();
  }

  return jsonOutput({ ok: true, added: added });
}

function jsonOutput(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function safeCell(v) {
  if (v === null || v === undefined) {
    return '';
  }
  var str = typeof v === 'string' ? v : String(v);
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}
