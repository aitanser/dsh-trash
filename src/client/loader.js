/**
 * dsh-trash — Client half.
 *
 * Two surfaces:
 *  1. A row in the Session context menu (`sidebar.workspaces.session.menu.item`)
 *     that opens a confirmation dialog showing size / last activity / file count.
 *  2. A row in Settings → General → Data management that opens the management
 *     panel: session list with batch selection, and the trash with restore/purge.
 *
 * The host supplies the data through `/cleanup/*`; this half never touches the
 * filesystem.
 */
window.__ModuleLoader__.load({
  id: '@aitanser/dsh-trash',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
