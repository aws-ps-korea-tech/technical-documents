import React from 'react';
import HelpButton from '@site/src/components/HelpButton';

// Wraps every page so the floating help menu appears on the whole site.
export default function Root({children}) {
  return (
    <>
      {children}
      <HelpButton />
    </>
  );
}
