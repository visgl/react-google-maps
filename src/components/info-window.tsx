import React, {
  CSSProperties,
  FunctionComponent,
  PropsWithChildren,
  ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import {createPortal} from 'react-dom';
import {deepEqual as isDeepEqual} from 'fast-equals';

import {useMap} from '../hooks/use-map';
import {useMapsEventListener} from '../hooks/use-maps-event-listener';
import {useMapsLibrary} from '../hooks/use-maps-library';
import {useMemoized} from '../hooks/use-memoized';
import {setValueForStyles} from '../libraries/set-value-for-styles';
import {isAdvancedMarker} from './advanced-marker';

export type InfoWindowProps = Omit<
  google.maps.InfoWindowOptions,
  'headerContent' | 'content' | 'pixelOffset'
> & {
  style?: CSSProperties;
  className?: string;
  anchor?: google.maps.Marker | google.maps.marker.AdvancedMarkerElement | null;
  pixelOffset?: [number, number];
  shouldFocus?: boolean;
  onClose?: () => void;
  onCloseClick?: () => void;

  headerContent?: ReactNode;
};

/**
 * Component to render an Info Window with the Maps JavaScript API
 */
export const InfoWindow: FunctionComponent<
  PropsWithChildren<InfoWindowProps>
> = props => {
  const {
    // content options
    children,
    headerContent,

    style,
    className,
    pixelOffset,

    // open options
    anchor,
    shouldFocus,

    // events
    onClose,
    onCloseClick,

    // other options
    ...volatileInfoWindowOptions
  } = props;

  // ## create infowindow instance once the mapsLibrary is available.
  const mapsLibrary = useMapsLibrary('maps');
  const [infoWindow, setInfoWindow] = useState<google.maps.InfoWindow | null>(
    null
  );

  const contentContainerRef = useRef<HTMLElement | null>(null);
  const headerContainerRef = useRef<HTMLElement | null>(null);

  const infoWindowOptions = useMemoized(volatileInfoWindowOptions, isDeepEqual);

  // ---- initial mount: create content- and header container, create and
  // configure the InfoWindow instance
  useEffect(
    () => {
      if (!mapsLibrary) return;

      contentContainerRef.current = document.createElement('div');
      headerContainerRef.current = document.createElement('div');

      const opts: google.maps.InfoWindowOptions = {...infoWindowOptions};
      if (pixelOffset) {
        opts.pixelOffset = new google.maps.Size(pixelOffset[0], pixelOffset[1]);
      }

      if (headerContent) {
        // if headerContent is specified as string we can directly forward it,
        // otherwise we'll pass the element the portal will render into
        opts.headerContent =
          typeof headerContent === 'string'
            ? headerContent
            : headerContainerRef.current;
      }

      // intentionally shadowing the state variables here
      const infoWindow = new google.maps.InfoWindow(opts);
      infoWindow.setContent(contentContainerRef.current);

      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional to sync the imperative instance with state
      setInfoWindow(infoWindow);

      // unmount: remove infoWindow and content elements (note: close is called in a different effect-cleanup)
      return () => {
        infoWindow.setContent(null);

        contentContainerRef.current?.remove();
        headerContainerRef.current?.remove();

        contentContainerRef.current = null;
        headerContainerRef.current = null;

        setInfoWindow(null);
      };
    },
    // `infoWindowOptions` and other props are missing from dependencies:
    //
    // We don't want to re-create the infowindow instance
    // when the options change.
    // Updating the options is handled in the useEffect below.
    //
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapsLibrary]
  );

  // ---- update className and styles for `contentContainer`
  // prevStyleRef stores previously applied style properties, so they can be
  // removed when unset
  const prevStyleRef = useRef<CSSProperties | null>(null);
  useLayoutEffect(() => {
    if (!infoWindow || !contentContainerRef.current) return;

    setValueForStyles(
      contentContainerRef.current,
      style || null,
      prevStyleRef.current
    );

    prevStyleRef.current = style || null;

    if (className !== contentContainerRef.current.className)
      contentContainerRef.current.className = className || '';
  }, [infoWindow, className, style]);

  // ---- update options
  useEffect(
    () => {
      if (!infoWindow) return;

      const opts: google.maps.InfoWindowOptions = {...infoWindowOptions};
      if (!pixelOffset) {
        opts.pixelOffset = null;
      } else {
        opts.pixelOffset = new google.maps.Size(pixelOffset[0], pixelOffset[1]);
      }

      if (!headerContent) {
        opts.headerContent = null;
      } else {
        opts.headerContent =
          typeof headerContent === 'string'
            ? headerContent
            : headerContainerRef.current;
      }

      infoWindow.setOptions(opts);
    },

    // dependency `infoWindow` isn't needed since options are also passed
    // to the constructor when a new infoWindow is created.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [infoWindowOptions, pixelOffset, headerContent]
  );

  // ---- bind event handlers
  // Track whether the infowindow is currently open, so a width change
  // (below) does not reopen a window the user already closed. The
  // internal close/reopen for a width change must not fire onClose,
  // since the documented pattern unmounts the component in onClose.
  const isOpenRef = useRef(false);
  const suppressedCloseEventsRef = useRef(0);
  useMapsEventListener(infoWindow, 'close', () => {
    if (suppressedCloseEventsRef.current > 0) {
      suppressedCloseEventsRef.current -= 1;
      return;
    }
    isOpenRef.current = false;
    onClose?.();
  });
  useMapsEventListener(infoWindow, 'closeclick', onCloseClick);

  const map = useMap();

  // ---- adjust pixelOffset for AdvancedMarkers with custom content
  // This runs separately from opening the infowindow below, so that
  // changing options or pixelOffset only updates the options of the
  // already open infowindow instead of closing and reopening it,
  // which made the content flicker on every position change.
  useEffect(() => {
    if (!map || !infoWindow || !anchor) return;

    // Only do the infowindow adjusting when dealing with an AdvancedMarker
    if (isAdvancedMarker(anchor) && anchor.content instanceof Element) {
      const anchorBcr = anchor?.getBoundingClientRect();

      // This checks whether or not the anchor has custom content with our own
      // div wrapper. If not, that means we have a regular AdvancedMarker without
      // children, or an AdvancedMarker that uses the anchorLeft/anchorTop props.
      // In that case we do not want to adjust the infowindow since it is all handled correctly
      // by the Google Maps API.
      if (anchorBcr && anchor.dataset.origin === 'rgm') {
        // We can safely typecast here since we control that element and we know that
        // it is a div
        const anchorDomContent = anchor.content.firstElementChild
          ?.firstElementChild as Element;

        const contentBcr = anchorDomContent?.getBoundingClientRect();

        // center infowindow above marker
        const anchorOffsetX =
          contentBcr.x - anchorBcr.x + (contentBcr.width - anchorBcr.width) / 2;

        const anchorOffsetY = contentBcr.y - anchorBcr.y;

        const opts: google.maps.InfoWindowOptions = {...infoWindowOptions};

        opts.pixelOffset = new google.maps.Size(
          pixelOffset ? pixelOffset[0] + anchorOffsetX : anchorOffsetX,
          pixelOffset ? pixelOffset[1] + anchorOffsetY : anchorOffsetY
        );

        infoWindow.setOptions(opts);
      }
    }
  }, [infoWindow, anchor, map, infoWindowOptions, pixelOffset]);

  // ---- open info window when content and map are available
  // Options and pixelOffset are intentionally not dependencies here:
  // they are applied to the open infowindow via setOptions() in the
  // effects above, so changing them must not close and reopen it.
  useEffect(() => {
    // `anchor === null` means an anchor is defined but not ready yet.
    if (!map || !infoWindow || anchor === null) return;

    const isOpenedWithAnchor = !!anchor;
    const openOptions: google.maps.InfoWindowOpenOptions = {map};
    if (anchor) {
      openOptions.anchor = anchor;
    }

    if (shouldFocus !== undefined) {
      openOptions.shouldFocus = shouldFocus;
    }

    infoWindow.open(openOptions);
    isOpenRef.current = true;

    return () => {
      // Note: when the infowindow has an anchor, it will automatically show up again when the
      // anchor was removed from the map before infoWindow.close() is called but the it gets
      // added back to the map after that.
      // More information here: https://issuetracker.google.com/issues/343750849
      if (isOpenedWithAnchor) infoWindow.set('anchor', null);

      isOpenRef.current = false;
      infoWindow.close();
    };
  }, [infoWindow, anchor, map, shouldFocus]);

  // ---- reopen when minWidth or maxWidth changes
  // Width options only take effect when the infowindow opens, so an
  // open infowindow is closed and reopened to apply a new width. The
  // close event from this internal reopen is suppressed so onClose
  // does not fire, and a window the user already closed stays closed.
  const {minWidth, maxWidth} = infoWindowOptions;
  const prevWidthsRef = useRef<{
    minWidth?: number | null;
    maxWidth?: number | null;
  } | null>(null);
  useEffect(() => {
    const prevWidths = prevWidthsRef.current;
    prevWidthsRef.current = {minWidth, maxWidth};

    if (!prevWidths) return;
    if (prevWidths.minWidth === minWidth && prevWidths.maxWidth === maxWidth) {
      return;
    }
    if (!map || !infoWindow || anchor === null || !isOpenRef.current) return;

    const openOptions: google.maps.InfoWindowOpenOptions = {map};
    if (anchor) {
      openOptions.anchor = anchor;
    }
    if (shouldFocus !== undefined) {
      openOptions.shouldFocus = shouldFocus;
    }

    suppressedCloseEventsRef.current += 1;
    infoWindow.close();
    infoWindow.open(openOptions);
    isOpenRef.current = true;
  }, [infoWindow, anchor, map, shouldFocus, minWidth, maxWidth]);

  /* eslint-disable react-hooks/refs -- intentional access to refs during render to avoid cascading renders when creating portals */
  return (
    <>
      {contentContainerRef.current &&
        createPortal(children, contentContainerRef.current)}

      {headerContainerRef.current !== null &&
        createPortal(headerContent, headerContainerRef.current)}
    </>
  );
  /* eslint-enable react-hooks/refs */
};
