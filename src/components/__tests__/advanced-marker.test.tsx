import React from 'react';

import {initialize, mockInstances} from '@googlemaps/jest-mocks';
import {
  cleanup,
  fireEvent,
  queryByTestId,
  render
} from '@testing-library/react';
import '@testing-library/jest-dom';

import {AdvancedMarker, AdvancedMarkerAnchorPoint} from '../advanced-marker';
import {useMap} from '../../hooks/use-map';
import {useMapsLibrary} from '../../hooks/use-maps-library';

import {waitForMockInstance} from './__utils__/wait-for-mock-instance';

jest.mock('../../hooks/use-map');
jest.mock('../../hooks/use-maps-library');

let createMarkerSpy: jest.Mock;
let useMapMock: jest.MockedFn<typeof useMap>;
let useMapsLibraryMock: jest.MockedFn<typeof useMapsLibrary>;

let markerLib: google.maps.MarkerLibrary;
let mapInstance: google.maps.Map;

beforeEach(async () => {
  initialize();
  jest.clearAllMocks();

  // mocked versions of the useMap and useMapsLibrary functions
  useMapMock = jest.mocked(useMap);
  useMapsLibraryMock = jest.mocked(useMapsLibrary);

  // load the marker-lib that can be returned from the useMapsLibrary mock
  markerLib = (await google.maps.importLibrary(
    'marker'
  )) as google.maps.MarkerLibrary;

  // custom implementation of the AdvancedMarkerElement that has a properly
  // initialized content and an observeable constructor.
  createMarkerSpy = jest.fn();
  const AdvancedMarkerElement = class
    extends google.maps.marker.AdvancedMarkerElement
  {
    constructor(o?: google.maps.marker.AdvancedMarkerElementOptions) {
      createMarkerSpy(o);
      super(o);

      // @googlemaps/js-jest-mocks doesn't initialize the .content property
      // as the real implementation does (this would normally be a pin-element,
      // but for our purposes a div should suffice)
      this.content = document.createElement('div');
    }
  };

  // the element has to be registered for this override to work, but since we
  // can neither unregister nor re-register an element, a randomized name is
  // used for the element.
  customElements.define(
    `gmp-advanced-marker-${Math.random().toString(36).slice(2)}`,
    AdvancedMarkerElement
  );

  google.maps.marker.AdvancedMarkerElement = markerLib.AdvancedMarkerElement =
    AdvancedMarkerElement;
});

afterEach(() => {
  cleanup();
});

test('creates marker instance once map is ready', async () => {
  useMapsLibraryMock.mockReturnValue(null);
  useMapMock.mockReturnValue(null);

  const {rerender} = render(<AdvancedMarker position={{lat: 0, lng: 0}} />);

  expect(useMapsLibraryMock).toHaveBeenCalledWith('marker');
  expect(createMarkerSpy).not.toHaveBeenCalled();

  useMapsLibraryMock.mockImplementation(name => {
    expect(name).toEqual('marker');
    return markerLib;
  });
  const mockMap = new google.maps.Map(document.createElement('div'));
  useMapMock.mockReturnValue(mockMap);

  rerender(<AdvancedMarker position={{lat: 1, lng: 2}} />);

  expect(createMarkerSpy).toHaveBeenCalled();
});

describe('map and marker-library loaded', () => {
  beforeEach(() => {
    useMapsLibraryMock.mockImplementation(name => {
      expect(name).toEqual('marker');
      return markerLib;
    });

    mapInstance = new google.maps.Map(document.createElement('div'));
    useMapMock.mockReturnValue(mapInstance);
  });

  test('marker should be initialized', async () => {
    render(<AdvancedMarker position={{lat: 0, lng: 0}} />);

    expect(createMarkerSpy).toHaveBeenCalledTimes(1);
    expect(
      mockInstances.get(google.maps.marker.AdvancedMarkerElement)
    ).toHaveLength(1);
  });

  test('marker should have and update its position', async () => {
    const {rerender} = render(<AdvancedMarker position={{lat: 1, lng: 0}} />);
    const marker = await waitForMockInstance(
      google.maps.marker.AdvancedMarkerElement
    );

    expect(marker.position).toEqual({lat: 1, lng: 0});

    rerender(<AdvancedMarker position={{lat: 2, lng: 2}} />);

    expect(marker.position).toEqual({lat: 2, lng: 2});
  });

  test('marker class is set correctly without html content', async () => {
    render(
      <AdvancedMarker
        position={{lat: 1, lng: 2}}
        className={'classname-test'}
      />
    );

    const marker = mockInstances
      .get(google.maps.marker.AdvancedMarkerElement)
      .at(0) as google.maps.marker.AdvancedMarkerElement;

    expect(marker.content).toHaveClass('classname-test');
  });

  test('marker class and style are set correctly with html content', async () => {
    render(
      <AdvancedMarker
        position={{lat: 1, lng: 2}}
        className={'classname-test'}
        style={{width: 200}}>
        <div data-testid={'marker-content'}>Marker Content!</div>
      </AdvancedMarker>
    );

    const marker = mockInstances
      .get(google.maps.marker.AdvancedMarkerElement)
      .at(0) as google.maps.marker.AdvancedMarkerElement;

    const advancedMarkerWithClass = (
      marker.content as HTMLElement
    ).querySelector('.classname-test');

    expect(advancedMarkerWithClass).toBeTruthy();
    expect(advancedMarkerWithClass).toHaveStyle('width: 200px');

    expect(
      queryByTestId(marker.content as HTMLElement, 'marker-content')
    ).toBeTruthy();
  });

  test('keeps the marker and its content when the number of children changes', async () => {
    const mounted = jest.fn();
    const Child = () => {
      React.useEffect(() => mounted(), []);
      return <span data-testid={'child'} />;
    };

    const {rerender} = render(
      <AdvancedMarker position={{lat: 0, lng: 0}}>
        <Child />
      </AdvancedMarker>
    );
    const marker = await waitForMockInstance(
      google.maps.marker.AdvancedMarkerElement
    );
    const content = marker.content as HTMLElement;
    const child = queryByTestId(content, 'child');

    rerender(
      <AdvancedMarker position={{lat: 0, lng: 0}}>
        <Child />
        <span data-testid={'second-child'} />
      </AdvancedMarker>
    );

    expect(createMarkerSpy).toHaveBeenCalledTimes(1);
    expect(marker.map).toBe(mapInstance);
    expect(queryByTestId(content, 'second-child')).toBeTruthy();
    expect(queryByTestId(content, 'child')).toBe(child);
    expect(mounted).toHaveBeenCalledTimes(1);
  });

  test('disables custom content pointer targeting when clickable toggles off', async () => {
    const handleClick = jest.fn();

    const {rerender} = render(
      <AdvancedMarker
        position={{lat: 1, lng: 2}}
        clickable={true}
        onClick={handleClick}>
        <div data-testid={'marker-content'}>Marker Content!</div>
      </AdvancedMarker>
    );

    const marker = await waitForMockInstance(
      google.maps.marker.AdvancedMarkerElement
    );

    expect(marker.gmpClickable).toBe(true);
    expect((marker.content as HTMLElement).style.pointerEvents).toBe('all');
    expect((marker.content as HTMLElement).style.cursor).toBe('pointer');

    rerender(
      <AdvancedMarker
        position={{lat: 1, lng: 2}}
        clickable={false}
        onClick={handleClick}>
        <div data-testid={'marker-content'}>Marker Content!</div>
      </AdvancedMarker>
    );

    expect(marker.gmpClickable).toBe(false);
    expect((marker.content as HTMLElement).style.pointerEvents).toBe('none');
    expect((marker.content as HTMLElement).style.cursor).toBe('');
  });

  test('binds gmp-click events to onClick', async () => {
    const handleClick = jest.fn();

    render(
      <AdvancedMarker position={{lat: 1, lng: 2}} onClick={handleClick} />
    );

    const marker = await waitForMockInstance(
      google.maps.marker.AdvancedMarkerElement
    );

    const clickEvent = new Event('gmp-click');
    fireEvent(marker, clickEvent);

    expect(handleClick).toHaveBeenCalledWith(clickEvent);
    expect(marker.gmpClickable).toBe(true);
  });

  test('binds keyboard events and infers clickability from them', async () => {
    const handleKeyDown = jest.fn();
    const handleKeyUp = jest.fn();

    render(
      <AdvancedMarker
        position={{lat: 1, lng: 2}}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
      />
    );

    const marker = await waitForMockInstance(
      google.maps.marker.AdvancedMarkerElement
    );

    expect(marker.gmpClickable).toBe(true);

    const keyDownEvent = new KeyboardEvent('keydown', {key: 'Enter'});
    const keyUpEvent = new KeyboardEvent('keyup', {key: ' '});

    fireEvent(marker, keyDownEvent);
    fireEvent(marker, keyUpEvent);

    expect(handleKeyDown).toHaveBeenCalledWith(keyDownEvent);
    expect(handleKeyUp).toHaveBeenCalledWith(keyUpEvent);
  });

  test.todo('marker should work with options');

  describe('anchoring with modern API', () => {
    beforeEach(() => {
      (google.maps as any).version = '3.62.9';
    });

    test('anchorLeft/anchorTop should have precedence over anchorPoint', async () => {
      const consoleWarnSpy = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      render(
        <AdvancedMarker
          position={{lat: 0, lng: 0}}
          anchorLeft={'10px'}
          anchorTop={'20px'}
          anchorPoint={['10%', '20%']}>
          <div />
        </AdvancedMarker>
      );
      const marker = await waitForMockInstance(
        google.maps.marker.AdvancedMarkerElement
      );

      expect(marker.anchorLeft).toBe('10px');
      expect(marker.anchorTop).toBe('20px');
      expect(consoleWarnSpy.mock.calls).toMatchSnapshot();

      consoleWarnSpy.mockRestore();
    });

    test('anchorPoint should be used as fallback', async () => {
      render(
        <AdvancedMarker
          position={{lat: 0, lng: 0}}
          anchorPoint={['12%', '34%']}>
          <div />
        </AdvancedMarker>
      );
      const marker = await waitForMockInstance(
        google.maps.marker.AdvancedMarkerElement
      );

      expect(marker.anchorLeft).toBe('calc(-1 * 12%)');
      expect(marker.anchorTop).toBe('calc(-1 * 34%)');
    });
  });

  describe('anchoring with legacy API', () => {
    beforeEach(() => {
      (google.maps as any).version = '3.61.0';
    });

    test('anchorPoint is applied as css transform', async () => {
      render(
        <AdvancedMarker
          position={{lat: 0, lng: 0}}
          anchorPoint={AdvancedMarkerAnchorPoint.CENTER}>
          <div />
        </AdvancedMarker>
      );
      const marker = await waitForMockInstance(
        google.maps.marker.AdvancedMarkerElement
      );

      expect(marker.content).toBeInstanceOf(HTMLElement);
      expect((marker.content as HTMLElement).style.transform).toBe(
        'translate(50%, 100%) translate(calc(-1 * 50%), calc(-1 * 50%))'
      );
    });

    test('should warn when using anchorLeft/Top', async () => {
      const consoleWarnSpy = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      render(
        <AdvancedMarker
          position={{lat: 0, lng: 0}}
          anchorLeft={'10px'}
          anchorTop={'20px'}>
          <div />
        </AdvancedMarker>
      );
      await waitForMockInstance(google.maps.marker.AdvancedMarkerElement);

      expect(consoleWarnSpy.mock.calls).toMatchSnapshot();

      consoleWarnSpy.mockRestore();
    });
  });
});
