# vendor/jedi (Phase 10)

Python smart completion for Cronoff. Two pure-Python wheels, unpacked inside a background Pyodide by `index.html` (`w-py` worker, `LANG.ide`):

- `jedi-0.20.1-py2.py3-none-any.whl` (MIT) - bundles the typeshed stubs, which is why it is ~5 MB (about 15 MB unpacked in memory)
- `parso-0.8.7-py2.py3-none-any.whl` (MIT / PSF)

Not in any precache list. `sw.js` saves them in their own cache `cronoff-jedi-v1` the first time they are fetched; turning off "Python smart completion" deletes that cache.
To update: `pip download jedi parso --no-deps -d vendor/jedi`, then change the two file names in `LANG.ide` (index.html, search `parso-0.8.7`).
