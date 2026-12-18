import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RedirectIconWithPopover } from '~/app/components/RedirectIconWithPopover';
import { WorkspacesOptionInfo, WorkspacesRedirectStep } from '~/generated/data-contracts';

const buildOptionInfo = (id: string): WorkspacesOptionInfo => ({
  id,
  displayName: id,
  description: `${id} description`,
  labels: [],
});

const redirectChain: WorkspacesRedirectStep[] = [
  {
    source: buildOptionInfo('image-a'),
    target: buildOptionInfo('image-b'),
  },
];

describe('RedirectIconWithPopover', () => {
  const defaultProps = {
    redirectChain,
    popoverId: 'workspace-a-image',
    activePopoverId: null,
    pinnedPopoverId: null,
    onActiveChange: jest.fn(),
    onPinnedChange: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('clears active popover after delay on mouse leave', () => {
    render(<RedirectIconWithPopover {...defaultProps} />);

    fireEvent.mouseLeave(screen.getByTestId('redirect-icon'));

    expect(defaultProps.onActiveChange).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(1000);
    });

    expect(defaultProps.onActiveChange).toHaveBeenCalledWith(null);
  });

  it('does not clear active popover after the icon unmounts', () => {
    const { unmount } = render(<RedirectIconWithPopover {...defaultProps} />);

    fireEvent.mouseLeave(screen.getByTestId('redirect-icon'));
    unmount();

    act(() => {
      jest.advanceTimersByTime(1000);
    });

    expect(defaultProps.onActiveChange).not.toHaveBeenCalled();
  });
});
