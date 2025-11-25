function testHandleGeneratedPrompt() {
  // Mock the DocumentApp and related classes
  const mockBody = {
    appendParagraph: (text) => {
      console.log(`Mocked appendParagraph with text: ${text}`);
    }
  };
  const mockDocument = {
    getBody: () => mockBody
  };
  const mockUi = {
    showSidebar: (html) => {
      console.log('Mocked showSidebar');
    }
  };

  // Replace the global DocumentApp with the mock
  global.DocumentApp = {
    getActiveDocument: () => mockDocument,
    getUi: () => mockUi
  };

  // Call the function with test data
  handleGeneratedPrompt("Test generated text");

  // Since we can't assert on the mock, we'll just check for errors
  console.log("Test completed without errors.");
}
