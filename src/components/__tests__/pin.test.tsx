import React from 'react';
import {initialize, mockInstances} from '@googlemaps/jest-mocks';
import {cleanup, render} from '@testing-library/react';

import {AdvancedMarker} from '../advanced-marker';
import {Marker3DContext} from '../marker-3d';
import {Pin, PinProps} from '../pin';
import {useMap} from '../../hooks/use-map';
import {useMapsLibrary} from '../../hooks/use-maps-library';

import {waitForSpy} from './__utils__/wait-for-spy';

jest.mock('../../hooks/use-map');
jest.mock('../../hooks/use-maps-library');

let useMapMock: jest.MockedFn<typeof useMap>;
let useMapsLibraryMock: jest.MockedFn<typeof useMapsLibrary>;
let mapInstance: google.maps.Map;
let markerLib: google.maps.MarkerLibrary;

let createMarkerSpy: jest.Mock<
  void,
  [google.maps.marker.AdvancedMarkerElementOptions]
>;
let createPinElementSpy: jest.Mock<
  void,
  [google.maps.marker.PinElementOptions]
>;

beforeEach(async () => {
  initialize();
  jest.clearAllMocks();

  useMapMock = jest.mocked(useMap);
  useMapsLibraryMock = jest.mocked(useMapsLibrary);

  mapInstance = new google.maps.Map(document.createElement('div'));
  useMapMock.mockReturnValue(mapInstance);

  markerLib = (await google.maps.importLibrary(
    'marker'
  )) as google.maps.MarkerLibrary;
  useMapsLibraryMock.mockReturnValue(markerLib);

  createMarkerSpy = jest.fn();

  const AdvancedMarkerElement = class
    extends google.maps.marker.AdvancedMarkerElement
  {
    constructor(options: google.maps.marker.AdvancedMarkerElementOptions) {
      createMarkerSpy(options);
      super(options);
      this.content = document.createElement('div');
    }
  };

  customElements.define(
    `gmp-advanced-marker-${Math.random().toString(36).slice(2)}`,
    AdvancedMarkerElement
  );

  google.maps.marker.AdvancedMarkerElement = markerLib.AdvancedMarkerElement =
    AdvancedMarkerElement;

  createPinElementSpy = jest.fn();

  google.maps.marker.PinElement = class extends google.maps.marker.PinElement {
    __options: google.maps.marker.PinElementOptions;
    constructor(options: google.maps.marker.PinElementOptions) {
      super(options);
      this.__options = options;
      createPinElementSpy(options);
    }
  };
});

afterEach(() => {
  cleanup();
});

test('pin view logs an error when used outside of AdvancedMarker', async () => {
  const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

  render(<Pin />);

  // expect an error-message to be written to console
  const errorArgs = await waitForSpy(errorSpy);

  expect(errorArgs).toMatchSnapshot();

  // assert that no instance was created
  expect(mockInstances.get(google.maps.marker.PinElement)).toHaveLength(0);
});

describe.each([
  ['modern', true],
  ['legacy', false]
])('%s Pin re-rendering', (_name, isModern) => {
  let customElementsGetSpy: jest.SpyInstance;

  beforeEach(() => {
    const FakePinElement = class extends HTMLElement {
      glyph: google.maps.marker.PinElementOptions['glyph'] = null;
      get element() {
        return this;
      }
      constructor(options: google.maps.marker.PinElementOptions) {
        super();
        createPinElementSpy(options);
      }
    };
    customElements.define(
      `fake-pin-${Math.random().toString(36).slice(2)}`,
      FakePinElement
    );
    google.maps.marker.PinElement = markerLib.PinElement =
      FakePinElement as unknown as typeof google.maps.marker.PinElement;

    const getCustomElement = customElements.get.bind(customElements);
    customElementsGetSpy = jest
      .spyOn(customElements, 'get')
      .mockImplementation(name =>
        name === 'gmp-pin'
          ? isModern
            ? FakePinElement
            : undefined
          : getCustomElement(name)
      );
  });

  afterEach(() => {
    customElementsGetSpy.mockRestore();
  });

  test('does not recreate the PinElement when re-rendered with the same props', async () => {
    const {rerender} = render(
      <AdvancedMarker>
        <Pin background={'yellow'} glyphText={'1'} />
      </AdvancedMarker>
    );

    await waitForSpy(createPinElementSpy);
    expect(createPinElementSpy).toHaveBeenCalledTimes(1);
    expect(createPinElementSpy.mock.lastCall![0]).toHaveProperty(
      isModern ? 'glyphText' : 'glyph',
      '1'
    );

    for (let i = 0; i < 5; i++) {
      rerender(
        <AdvancedMarker>
          <Pin background={'yellow'} glyphText={'1'} />
        </AdvancedMarker>
      );
    }

    expect(createPinElementSpy).toHaveBeenCalledTimes(1);
  });

  test('does not recreate the PinElement inside Marker3D when re-rendered with the same props', () => {
    const marker3dContext = {
      marker: document.createElement(
        'div'
      ) as unknown as google.maps.maps3d.Marker3DElement,
      setContentHandledExternally: () => {}
    };
    const renderPin = () => (
      <Marker3DContext.Provider value={marker3dContext}>
        <Pin background={'yellow'} glyphText={'1'} />
      </Marker3DContext.Provider>
    );

    const {rerender} = render(renderPin());
    expect(createPinElementSpy).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 5; i++) {
      rerender(renderPin());
    }

    expect(createPinElementSpy).toHaveBeenCalledTimes(1);
  });

  test('recreates the PinElement when a prop changes', async () => {
    const {rerender} = render(
      <AdvancedMarker>
        <Pin background={'yellow'} />
      </AdvancedMarker>
    );

    await waitForSpy(createPinElementSpy);

    rerender(
      <AdvancedMarker>
        <Pin background={'blue'} />
      </AdvancedMarker>
    );

    expect(createPinElementSpy).toHaveBeenCalledTimes(2);
    expect(createPinElementSpy.mock.lastCall![0].background).toBe('blue');
  });

  test('does not pass children to the PinElement options', async () => {
    const {rerender} = render(
      <AdvancedMarker>
        <Pin background={'yellow'}>
          <span>glyph</span>
        </Pin>
      </AdvancedMarker>
    );

    await waitForSpy(createPinElementSpy);
    expect(createPinElementSpy.mock.lastCall![0]).not.toHaveProperty(
      'children'
    );

    rerender(
      <AdvancedMarker>
        <Pin background={'yellow'}>
          <span>glyph</span>
        </Pin>
      </AdvancedMarker>
    );

    expect(createPinElementSpy).toHaveBeenCalledTimes(1);
  });
});

// skipped due to a broken implementation of Pin in @googlemaps/jest-mocks
xtest('props are passed to Pin instance', async () => {
  const pinViewProps: PinProps = {
    background: 'yellow',
    borderColor: 'green'
  };

  const {rerender} = render(
    <AdvancedMarker>
      <Pin {...pinViewProps} />
    </AdvancedMarker>
  );

  await waitForSpy(createPinElementSpy);

  expect(createMarkerSpy).toHaveBeenCalled();

  expect(createPinElementSpy).toHaveBeenCalled();
  expect(createPinElementSpy.mock.lastCall![0]).toEqual(pinViewProps);

  rerender(
    <AdvancedMarker>
      <Pin background={'blue'} borderColor={'black'} scale={1.2} />
    </AdvancedMarker>
  );

  const [lastOptions] = createPinElementSpy.mock.lastCall!;

  expect(lastOptions.background).toEqual('blue');
  expect(lastOptions.borderColor).toEqual('black');
  expect(lastOptions.scale).toEqual(1.2);
});
