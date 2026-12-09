import { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import {
  LayoutDashboard,
  Shield,
  Package,
  Factory,
  ShoppingCart,
  DollarSign,
  LogOut,
  FileText,
  ChevronDown,
  ChevronRight,
  Activity,
  ListChecks,
  Truck,
  AlertTriangle,
  Users,
  Receipt,
  BarChart3,
  type LucideIcon
} from 'lucide-react'

interface SidebarProps {
  userRole: string | null
}

interface ChildItem {
  name: string
  icon: LucideIcon
  path: string
}

interface MenuItem {
  name: string
  icon: LucideIcon
  path: string
  roles: string[]
  children?: ChildItem[]
}

const Sidebar = ({ userRole }: SidebarProps) => {
  const navigate = useNavigate()
  const location = useLocation()
  const { signOut, user } = useAuth()
  const [expandedMenus, setExpandedMenus] = useState<string[]>([])

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  const toggleExpand = (name: string) => {
    setExpandedMenus(prev =>
      prev.includes(name)
        ? prev.filter(item => item !== name)
        : [...prev, name]
    )
  }

  const getMenuItems = (): MenuItem[] => {
    const allItems: MenuItem[] = [
      {
        name: 'Dashboard',
        icon: LayoutDashboard,
        path: '/',
        roles: ['admin', 'executive_manager', 'executive'],
        children: [
          { name: 'Overview', icon: Activity, path: '/' },
          { name: 'Pending Approvals', icon: ListChecks, path: '/?view=approvals' },
        ]
      },
      { name: 'Admin', icon: Shield, path: '/admin', roles: ['admin'] },
      {
        name: 'Production',
        icon: Factory,
        path: '/production',
        roles: ['production_manager', 'admin', 'executive_manager', 'executive'],
        children: [
          { name: 'Dashboard', icon: Activity, path: '/production' },
          { name: 'Production Lines', icon: Factory, path: '/production?view=lines' },
          { name: 'Batches', icon: ListChecks, path: '/production?view=batches' },
          { name: 'Requests', icon: AlertTriangle, path: '/production?view=requests' },
        ]
      },
      {
        name: 'Warehouse',
        icon: Package,
        path: '/warehouse',
        roles: ['storekeeper', 'admin', 'executive_manager', 'executive'],
        children: [
          { name: 'Dashboard', icon: Activity, path: '/warehouse' },
          { name: 'Inventory', icon: Package, path: '/warehouse?view=inventory' },
          { name: 'Pending Transfers', icon: Truck, path: '/warehouse?view=transfers' },
          { name: 'Shipments', icon: ListChecks, path: '/warehouse?view=shipments' },
          { name: 'Material Requests', icon: AlertTriangle, path: '/warehouse?view=requests' },
        ]
      },
      {
        name: 'Sales',
        icon: ShoppingCart,
        path: '/sales',
        roles: ['sales_personnel', 'sales', 'admin', 'executive_manager', 'executive'],
        children: [
          { name: 'Dashboard', icon: Activity, path: '/sales' },
          { name: 'Orders', icon: ShoppingCart, path: '/sales?view=orders' },
          { name: 'Customers', icon: Users, path: '/sales?view=customers' },
          { name: 'Invoices', icon: FileText, path: '/sales?view=invoices' },
          { name: 'Gate Passes', icon: Truck, path: '/sales?view=gatepasses' },
          { name: 'Payments', icon: DollarSign, path: '/sales?view=payments' },
        ]
      },
      {
        name: 'Finance',
        icon: DollarSign,
        path: '/finance',
        roles: ['finance_officer', 'finance', 'admin', 'executive_manager', 'executive'],
        children: [
          { name: 'Dashboard', icon: Activity, path: '/finance' },
          { name: 'Transactions', icon: ListChecks, path: '/finance?view=transactions' },
          { name: 'Invoices', icon: Receipt, path: '/finance/invoices' },
          { name: 'Reports', icon: BarChart3, path: '/finance/reports' },
        ]
      },
    ]

    return allItems.filter(item => userRole && item.roles.includes(userRole))
  }

  const menuItems = getMenuItems()
  const currentUrl = location.pathname + location.search

  // Match parent when on base path OR a nested route like /finance/invoices
  const isPathActive = (path: string) =>
    location.pathname === path || location.pathname.startsWith(path + '/')

  const activeParentName = menuItems.find(i => i.children && isPathActive(i.path))?.name

  return (
    <aside className="fixed left-0 top-0 h-screen w-64 bg-white border-r border-gray-200 flex flex-col z-40" aria-label="Application Sidebar">
      <div className="p-6 border-b border-gray-200">
        <h1 className="text-xl font-bold text-gray-900">YIZUTA Food Complex</h1>
        <p className="text-xs text-gray-500 mt-1">Management System</p>
      </div>

      <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {menuItems.length === 0 ? (
          <div className="text-center text-gray-500 text-sm py-4">
            No menu items<br />
            <span className="text-xs">Role: {userRole || 'null'}</span>
          </div>
        ) : (
          menuItems.map((item) => {
            const Icon = item.icon
            const hasChildren = !!item.children && item.children.length > 0
            const isExpanded = expandedMenus.includes(item.name) || item.name === activeParentName
            const isParentActive = isPathActive(item.path)

            return (
              <div key={item.name}>
                <button
                  onClick={() => {
                    if (hasChildren) {
                      toggleExpand(item.name)
                      navigate(item.path)
                    } else {
                      navigate(item.path)
                    }
                  }}
                  aria-current={isParentActive ? 'page' : undefined}
                  aria-expanded={hasChildren ? isExpanded : undefined}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                    isParentActive ? 'bg-blue-50 text-blue-600' : 'text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <div className="flex items-center">
                    <Icon className="w-5 h-5 mr-3" aria-hidden="true" />
                    {item.name}
                  </div>
                  {hasChildren && (isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />)}
                </button>

                {hasChildren && isExpanded && (
                  <div className="ml-4 mt-1 space-y-1 border-l-2 border-gray-200 pl-2">
                    {item.children!.map((child) => {
                      const ChildIcon = child.icon
                      const isChildActive = child.path === currentUrl
                      return (
                        <button
                          key={child.name}
                          onClick={() => navigate(child.path)}
                          aria-current={isChildActive ? 'page' : undefined}
                          className={`w-full flex items-center px-3 py-2 text-xs font-medium rounded-lg transition-colors ${
                            isChildActive ? 'bg-blue-50 text-blue-600' : 'text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          <ChildIcon className="w-4 h-4 mr-2" aria-hidden="true" />
                          {child.name}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })
        )}
      </nav>

      <div className="p-4 border-t border-gray-200">
        <div className="flex items-center mb-3">
          <div className="w-10 h-10 rounded-full bg-blue-600 flex items-center justify-center text-white font-semibold" aria-hidden="true">
            {user?.email?.charAt(0).toUpperCase() || 'U'}
          </div>
          <div className="ml-3 overflow-hidden">
            <p className="text-sm font-medium text-gray-900 truncate">{user?.email?.split('@')[0] || 'User'}</p>
            <p className="text-xs text-gray-500 truncate">{userRole || 'Loading...'}</p>
          </div>
        </div>
        <button
          onClick={handleSignOut}
          aria-label="Sign out of the application"
          className="w-full flex items-center px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
        >
          <LogOut className="w-4 h-4 mr-2" aria-hidden="true" />
          Sign out
        </button>
      </div>
    </aside>
  )
}

export default Sidebar