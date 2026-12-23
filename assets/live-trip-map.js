'use strict';

const liveTripMap = (() => {
  const staleAfterMs = 120000;

  function create(container, {defaultCenter = null, showStopLabels = false} = {}) {
    let map;
    let markers = {};
    let lastStops = '';
    let trailLine;

    function clear() {
      if (map) map.remove();
      map = null;
      markers = {};
      trailLine = null;
      lastStops = '';
      container.hidden = true;
    }

    function update({vehicle, pickup, destination, status, fresh, trail = [], pickupLabel, destinationLabel}) {
      const points = [
        ['pickup', pickup, (showStopLabels&&pickupLabel)||'Punto de recogida', 'pickup'],
        ['destination', destination, (showStopLabels&&destinationLabel)||'Destino del viaje', 'destination'],
        ['vehicle', vehicle, fresh ? 'Vehículo' : 'Última ubicación del vehículo', fresh ? 'vehicle' : 'stale']
      ].filter(([, point]) => point);
      if (!points.length && !defaultCenter) {
        clear();
        return;
      }
      if (!window.L) return;
      container.hidden = false;
      if (!container.clientWidth) return;
      if (!map) {
        map = L.map(container, {scrollWheelZoom: false});
        if(defaultCenter) map.setView(defaultCenter, 13);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19, className: 'ft-map-tiles',
          attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'
        }).addTo(map);
      }

      for (const key of Object.keys(markers)) {
        if (!points.some(([name]) => name === key)) {
          markers[key].remove();
          delete markers[key];
        }
      }
      for (const [key, point, label, style] of points) {
        const position = [point.lat, point.lng];
        const tooltipText=document.createElement('span');tooltipText.textContent=label;
        if (!markers[key]) {
          markers[key] = L.marker(position, {
            icon: L.divIcon({className: 'ft-map-marker ft-map-' + style, html: key === 'vehicle' ? '🚘' : '', iconSize: key === 'vehicle' ? [38, 38] : [21, 21], iconAnchor: key === 'vehicle' ? [19, 19] : [10, 10]}),
            title: label, alt: label, zIndexOffset: key === 'vehicle' ? 1000 : 0
          }).bindTooltip(tooltipText,showStopLabels&&key!=='vehicle'?{permanent:true,direction:'auto',offset:[0,-9],className:'ft-stop-label'}:{}).addTo(map);
        } else {
          const marker = markers[key];
          marker.setLatLng(position).setTooltipContent(tooltipText);
          const element = marker.getElement();
          if (element) {
            element.classList.toggle('ft-map-vehicle', style === 'vehicle');
            element.classList.toggle('ft-map-stale', style === 'stale');
            element.title = label;
            element.setAttribute('aria-label', label);
          }
        }
      }
      const trace = trail.filter(p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat)<=90 && Math.abs(p.lng)<=180).map(p => [p.lat,p.lng]);
      if (trace.length >= 2) {
        if (!trailLine) trailLine = L.polyline(trace,{color:'#efc86a',weight:4,opacity:.9,interactive:false}).addTo(map);
        else trailLine.setLatLngs(trace);
      } else if (trailLine) { trailLine.remove(); trailLine = null; }
      map.invalidateSize({pan: false});
      const stopSignature = JSON.stringify([status, pickup, destination, Boolean(vehicle)]);
      if (lastStops !== stopSignature) {
        const bounds = points.map(([, point]) => [point.lat, point.lng]);
        if(bounds.length) map.fitBounds(bounds, {padding: [35, 35], maxZoom: 16, animate: false});
        else if(defaultCenter) map.setView(defaultCenter, 13);
        lastStops = stopSignature;
      } else if (vehicle && !map.getBounds().contains([vehicle.lat, vehicle.lng])) {
        map.panTo([vehicle.lat, vehicle.lng], {animate: false});
      }
    }

    return {update, clear};
  }

  function isFresh(timestamp) {
    const time = Date.parse(timestamp);
    const age = Date.now() - time;
    return Number.isFinite(time) && age >= -30000 && age <= staleAfterMs;
  }

  return {create, isFresh};
})();

