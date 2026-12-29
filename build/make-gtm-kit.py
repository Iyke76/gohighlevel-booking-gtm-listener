"""Build the GTM import kit for the GHL Booking Listener (exportFormatVersion 2).
usage: python3 build/make-gtm-kit.py
Reads dist/ghl-booking-listener-v<version>.gtm.html and writes
dist/gohighlevel-booking-gtm-container.json. Adapted from the UFT form kit
builder. Placeholder account/container IDs (0) and constants: nothing of a
real container goes in.
"""
import json, os, re, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VER = json.load(open(os.path.join(ROOT, "package.json")))["version"]
SRC = os.path.join(ROOT, "dist", "ghl-booking-listener-v%s.gtm.html" % VER)
OUT = os.path.join(ROOT, "dist", "gohighlevel-booking-gtm-container.json")
html = open(SRC, encoding="utf-8").read()
if "{{" in html:
    sys.exit("listener contains '{{', which GTM would read as a variable")
if ("window._ec_ghl_booking_version = '%s'" % VER) not in html:
    sys.exit("listener version does not match package.json")

ACC, CON = "0", "0"
FOLDER = "100"
INIT = "2147479573"       # built-in Initialization - All Pages
ALLPAGES = "2147479553"   # built-in All Pages (Page View)
ts = "0"                  # fixed, so the file only changes when its contents do


def T(k, v): return {"type": "TEMPLATE", "key": k, "value": v}
def B(k, v): return {"type": "BOOLEAN", "key": k, "value": "true" if v else "false"}
def I(k, v): return {"type": "INTEGER", "key": k, "value": str(v)}
def base(extra):
    d = {"accountId": ACC, "containerId": CON, "parentFolderId": FOLDER, "fingerprint": ts}
    d.update(extra)
    return d


variables, vid = [], [0]
def var(name, typ, params, notes=""):
    vid[0] += 1
    v = base({"variableId": str(vid[0]), "name": name, "type": typ, "parameter": params, "formatValue": {}})
    if notes: v["notes"] = notes
    variables.append(v)

var("Const - GA4 Measurement ID", "c", [T("value", "G-XXXXXXXXXX")], "Replace with your GA4 web stream Measurement ID.")
var("Const - Google Ads Conversion ID", "c", [T("value", "000000000")], "Replace with the numbers after AW- in your Google Ads conversion ID.")
var("Const - Google Ads Booking Label", "c", [T("value", "XXXXXXXXXXXXXXXXXXXX")],
    "Replace with the conversion label of your Google Ads booking conversion action (category: Book appointment).")
for k in ["ghl_calendar_id", "ghl_event_id", "ec_event_id", "ec_detection_method", "form_id"]:
    var("Dlv - " + k, "v", [I("dataLayerVersion", 2), B("setDefaultValue", False), T("name", k)])

triggers, tid = [], [0]
def ce(event):
    tid[0] += 1
    triggers.append(base({"triggerId": str(tid[0]), "name": "CE - " + event, "type": "CUSTOM_EVENT",
        "customEventFilter": [{"type": "EQUALS", "parameter": [T("arg0", "{{_event}}"), T("arg1", event)]}]}))
    return str(tid[0])
t_book, t_start = ce("ghl_booking_complete"), ce("ec_booking_interaction")

tags, gid = [], [0]
def tag(name, typ, params, trig, notes="", prio=None):
    gid[0] += 1
    t = base({"tagId": str(gid[0]), "name": name, "type": typ, "parameter": params, "firingTriggerId": [trig],
              "tagFiringOption": "ONCE_PER_EVENT", "monitoringMetadata": {"type": "MAP"},
              "consentSettings": {"consentStatus": "NOT_SET"}})
    if notes: t["notes"] = notes
    if prio is not None: t["priority"] = {"type": "INTEGER", "value": str(prio)}
    tags.append(t)

def table(rows):
    return {"type": "LIST", "key": "eventSettingsTable", "list": [
        {"type": "MAP", "map": [T("parameter", k), T("parameterValue", v)]} for k, v in rows]}

tag("cHTML - GHL booking listener v%s" % VER, "html", [T("html", html), B("supportDocumentWrite", False)], ALLPAGES,
    "iyrexmedia.com/gtm-form-listeners/gohighlevel-booking/ . Edit window.EC_GHL_BOOKING_CONFIG at the top "
    "(extraHosts for white-label calendar domains, onlyCalendarIds).", prio=10)
tag("Google Analytics - GA4 stream", "dest_ga", [T("destinationId", "{{Const - GA4 Measurement ID}}")], INIT,
    "New tagging experience destination tag. Skip it if your container already has a Google Analytics tag for this stream.")
tag("Google Ads - Account", "dest_aw", [T("destinationId", "AW-{{Const - Google Ads Conversion ID}}")], INIT,
    "New tagging experience destination tag. Skip it if your container already has a Google Ads tag for this account.")
tag("GA4 - book_appointment", "gaawe", [B("sendEcommerceData", False), T("eventName", "book_appointment"),
    T("measurementIdOverride", "{{Const - GA4 Measurement ID}}"),
    table([("calendar_id", "{{Dlv - ghl_calendar_id}}"), ("detection_method", "{{Dlv - ec_detection_method}}")])], t_book,
    "Mark book_appointment as a key event in GA4 Admin. No contact data is sent.")
tag("GA4 - booking_started", "gaawe", [B("sendEcommerceData", False), T("eventName", "booking_started"),
    T("measurementIdOverride", "{{Const - GA4 Measurement ID}}"),
    table([("calendar_id", "{{Dlv - form_id}}")])], t_start,
    "First click into a calendar. Analytics only: never use it as an ad conversion.")
tag("Google Ads - Booking conversion", "awct", [
    B("enableNewCustomerReporting", False), B("enableConversionLinker", True), B("enableProductReporting", False),
    T("conversionId", "{{Const - Google Ads Conversion ID}}"), T("conversionLabel", "{{Const - Google Ads Booking Label}}"),
    T("orderId", "{{Dlv - ghl_event_id}}"),
    T("conversionCookiePrefix", "_gcl"), B("enableShippingData", False), B("rdp", False)], t_book,
    "Transaction ID = ghl_event_id, so a repeat push never counts twice. No Enhanced Conversions: the booking message carries no contact data.")

kit = {"exportFormatVersion": 2, "exportTime": "2026-12-29 00:00:00",
       "containerVersion": {"path": "accounts/0/containers/0/versions/0", "accountId": ACC, "containerId": CON,
           "containerVersionId": "0", "container": {"path": "accounts/0/containers/0", "accountId": ACC, "containerId": CON,
               "name": "GHL Booking Listener kit", "publicId": "GTM-XXXXXXX", "usageContext": ["WEB"]},
           "tag": tags, "trigger": triggers, "variable": variables,
           "folder": [{"accountId": ACC, "containerId": CON, "folderId": FOLDER,
                       "name": "GHL Booking Listener (iyrexmedia.com)", "fingerprint": ts}],
           "builtInVariable": [{"accountId": ACC, "containerId": CON, "type": "EVENT", "name": "Event"}],
           "fingerprint": ts}}
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(kit, f, indent=4, ensure_ascii=False)
    f.write("\n")
print("Wrote dist/%s: tags %d, triggers %d, variables %d" % (os.path.basename(OUT), len(tags), len(triggers), len(variables)))
