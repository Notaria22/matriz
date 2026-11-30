import Sidebar from "./Sidebar";
import Footer from "./Footer";

const MainLayout = ({ children }) => {
  return (
    <div className="flex min-h-screen bg-gray-50">
      <Sidebar />

      {/* Main Content */}
      <div className="flex-1 ml-64 flex flex-col">
        <main className="p-8 flex-1">{children}</main>
        <Footer />
      </div>
    </div>
  );
};

export default MainLayout;
