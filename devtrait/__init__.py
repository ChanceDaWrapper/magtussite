"""The league's dev trait regression engine, vendored from the Regression System app.

regression.py and config.py are copies of the app's files (Regression System/, 2026-12-22); the changes are
regression.py's `import config` made relative, and rookie grace's `years_pro <= N` made `< N` (N seasons, counted
from 0), and overrides accepting "pid:<rosterId>" keys. Re-copy them to pick up engine changes. league_settings.json is the
commissioner's saved league settings from that app (LeagueSettings.as_dict()). site.py feeds it the site's data.
"""
