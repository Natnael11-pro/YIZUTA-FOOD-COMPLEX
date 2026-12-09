/* eslint-disable react-hooks/set-state-in-effect */
import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../config/supabase'
import { useAuth } from '../../context/AuthContext'
import {
  Package, Truck, ArrowUpRight, AlertTriangle, Plus, Edit2,
  CheckCircle, XCircle, BarChart3, PieChart, Clock, TrendingUp, Layers
} from 'lucide-react'
import {
  PieChart as RechartsPie, Pie, Cell, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend
} from 'recharts'
import AddInventoryModal from '../../components/AddInventoryModal'
import EditInventoryModal from '../../components/EditInventoryModal'
import AddShipmentModal from '../../components/AddShipmentModal'

interface InventoryItem {
  id: string
  item_name: string
  sku: string
  quantity: number
  reorder_level: number
  unit: string
  category: string | null
  status: string
  created_at: string
  unit_cost?: number
  location?: string
}

interface Shipment {
  id: string
  item_id: string
  type: 'inbound' | 'outbound'
  quantity: number
  supplier: string | null
  client: string | null
  notes: string | null
  created_at: string
  inventory?: { item_name: string }
}

interface MaterialRequest {
  id: string
  requested_by_name: string
  material_name: string
  quantity: number
  unit: string
  urgency: 'low' | 'medium' | 'high'
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
}

interface TransferRequest {
  id: string
  batch_id: string
  product_name: string
  quantity: number
  unit: string
  status: 'pending' | 'accepted' | 'rejected'
  created_at: string
  reviewed_at?: string
  rejection_reason?: string
}

const WarehousePage = () => {
  const { userRole } = useAuth()
  const canModifyWarehouse = userRole === 'storekeeper'

  const [searchParams] = useSearchParams()
  const view = searchParams.get('view') || 'dashboard' // ✅ single source of truth

  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [shipments, setShipments] = useState<Shipment[]>([])
  const [pendingRequests, setPendingRequests] = useState<MaterialRequest[]>([])
  const [transferRequests, setTransferRequests] = useState<TransferRequest[]>([])
  const [reqLoading, setReqLoading] = useState(false)
  const [loading, setLoading] = useState(true)

  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [isShipmentModalOpen, setIsShipmentModalOpen] = useState(false)
  const [editingItemId, setEditingItemId] = useState<string | null>(null)

  const fetchPendingRequests = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('material_requests')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
      if (error) throw error
      setPendingRequests(data || [])
    } catch (error) {
      console.error('Error fetching requests:', error)
    }
  }, [])

  const fetchTransferRequests = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('transfer_requests')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
      if (error) throw error
      setTransferRequests(data || [])
    } catch (error) {
      console.error('Error fetching transfer requests:', error)
    }
  }, [])

  const checkAndCreateProductionRequests = async (currentInventory: InventoryItem[]) => {
    const lowStockItemsMap = new Map<string, InventoryItem>()
    currentInventory.forEach(item => {
      if (item.quantity <= item.reorder_level) {
        const cleanName = item.item_name.trim()
        if (!lowStockItemsMap.has(cleanName)) lowStockItemsMap.set(cleanName, item)
      }
    })

    for (const [cleanItemName, item] of lowStockItemsMap) {
      const { data: existingRequest } = await supabase
        .from('production_requests')
        .select('id')
        .eq('item_name', cleanItemName)
        .eq('status', 'pending')
        .single()
      if (existingRequest) continue

      const { data: pendingTransfer } = await supabase
        .from('transfer_requests')
        .select('id')
        .eq('product_name', cleanItemName)
        .eq('status', 'pending')
        .single()
      if (pendingTransfer) {
        console.log(`Skipping ${cleanItemName}: Goods already pending transfer.`)
        continue
      }

      const { error } = await supabase
        .from('production_requests')
        .insert({ item_name: cleanItemName, quantity_needed: item.reorder_level * 2, status: 'pending' })
      if (error) console.error(`Failed to auto-generate request for ${cleanItemName}:`, error)
      else console.log(`✅ Auto-generated production request for ${cleanItemName}`)
    }
  }

  const handleRequestAction = async (id: string, action: 'approved' | 'rejected') => {
    setReqLoading(true)
    try {
      const { data: requestData } = await supabase.from('material_requests').select('*').eq('id', id).single()
      if (!requestData) throw new Error('Request not found')

      const { error } = await supabase.from('material_requests').update({ status: action }).eq('id', id)
      if (error) throw error

      if (action === 'approved' && requestData) {
        const inventoryItem = inventory.find(
          item => item.item_name.toLowerCase() === requestData.material_name.toLowerCase()
        )
        const unitCost = inventoryItem?.unit_cost || 0
        const totalCost = requestData.quantity * unitCost
        const { error: expenseError } = await supabase.from('financial_transactions').insert({
          transaction_type: 'expense',
          category: 'production_materials',
          amount: totalCost,
          reference_id: requestData.id,
          transaction_date: new Date().toISOString(),
          description: `Raw materials for production: ${requestData.material_name} (${requestData.quantity} ${requestData.unit})`
        })
        if (expenseError) console.error('Error creating expense:', expenseError)
      }

      await fetchPendingRequests()
      alert(`Request ${action} successfully!`)
    } catch (error) {
      console.error('Error updating request:', error)
      alert('Error updating request: ' + (error as Error).message)
    } finally {
      setReqLoading(false)
    }
  }

  const handleAcceptTransfer = async (requestId: string, request: TransferRequest) => {
    if (!confirm(`Accept ${request.quantity} ${request.unit} of ${request.product_name} into warehouse?`)) return
    try {
      const existingItem = inventory.find(
        item => item.item_name.toLowerCase() === request.product_name.toLowerCase()
      )
      if (existingItem) {
        const newQuantity = existingItem.quantity + request.quantity
        const { error } = await supabase.from('inventory').update({ quantity: newQuantity }).eq('id', existingItem.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('inventory').insert({
          item_name: request.product_name,
          sku: `FG-${request.batch_id.slice(0, 8).toUpperCase()}`,
          category: 'finished_good',
          quantity: request.quantity,
          unit: request.unit,
          reorder_level: 10,
          status: 'in_stock',
          location: 'Main Warehouse'
        })
        if (error) throw error
      }
      const { error: updateError } = await supabase.from('transfer_requests').update({
        status: 'accepted',
        reviewed_at: new Date().toISOString(),
        reviewed_by: (await supabase.auth.getUser()).data.user?.id
      }).eq('id', requestId)
      if (updateError) throw updateError

      alert('Transfer accepted! Inventory updated.')
      await fetchData()
      await fetchTransferRequests()
    } catch (error) {
      console.error('Error accepting transfer:', error)
      alert('Failed to accept transfer')
    }
  }

  const handleRejectTransfer = async (requestId: string) => {
    const reason = prompt('Enter rejection reason (e.g., Warehouse full, No space):')
    if (!reason) return
    try {
      const { error } = await supabase.from('transfer_requests').update({
        status: 'rejected',
        reviewed_at: new Date().toISOString(),
        reviewed_by: (await supabase.auth.getUser()).data.user?.id,
        rejection_reason: reason
      }).eq('id', requestId)
      if (error) throw error
      alert('Transfer rejected.')
      await fetchTransferRequests()
    } catch (error) {
      console.error('Error rejecting transfer:', error)
      alert('Failed to reject transfer')
    }
  }

  const fetchData = useCallback(async () => {
    try {
      const { data: inventoryData, error: inventoryError } = await supabase
        .from('inventory').select('*').order('created_at', { ascending: false })
      if (inventoryError) throw inventoryError
      setInventory(inventoryData || [])
      if (inventoryData && inventoryData.length > 0) await checkAndCreateProductionRequests(inventoryData)

      const { data: shipmentsData, error: shipmentsError } = await supabase
        .from('shipments').select('*, inventory:item_id(item_name)')
        .order('created_at', { ascending: false }).limit(50)
      if (shipmentsError) throw shipmentsError
      setShipments(shipmentsData || [])

      await fetchPendingRequests()
      await fetchTransferRequests()
    } catch (error) {
      console.error('Error fetching data:', error)
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchPendingRequests, fetchTransferRequests])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const totalItems = inventory.length
  const itemsReceived = shipments.filter((s: Shipment) => s.type === 'inbound').length
  const itemsShipped = shipments.filter((s: Shipment) => s.type === 'outbound').length
  const lowStockItems = inventory.filter((item: InventoryItem) => item.quantity <= item.reorder_level).length

  const categoryData = inventory.reduce((acc: { name: string; value: number }[], item) => {
    const category = item.category || 'Uncategorized'
    const existing = acc.find(c => c.name === category)
    if (existing) existing.value += item.quantity
    else acc.push({ name: category, value: item.quantity })
    return acc
  }, [])

  const statusData = [
    { name: 'In Stock', value: inventory.filter(i => i.quantity > i.reorder_level).length, color: '#10b981' },
    { name: 'Low Stock', value: inventory.filter(i => i.quantity <= i.reorder_level && i.quantity > 0).length, color: '#f59e0b' },
    { name: 'Critical', value: inventory.filter(i => i.quantity === 0).length, color: '#ef4444' }
  ].filter(s => s.value > 0)

  const shipmentActivityData = shipments.slice(0, 10).map(s => ({
    name: s.inventory?.item_name || 'Unknown',
    inbound: s.type === 'inbound' ? s.quantity : 0,
    outbound: s.type === 'outbound' ? s.quantity : 0
  })).reverse()

  const getStatusBadge = (item: InventoryItem) => {
    if (item.quantity === 0)
      return <span className="px-2.5 py-1 text-xs font-medium rounded-full bg-red-100 text-red-700">Critical</span>
    if (item.quantity <= item.reorder_level)
      return <span className="px-2.5 py-1 text-xs font-medium rounded-full bg-yellow-100 text-yellow-700">Low Stock</span>
    return <span className="px-2.5 py-1 text-xs font-medium rounded-full bg-green-100 text-green-700">In Stock</span>
  }

  const handleEdit = (item: InventoryItem) => {
    setEditingItemId(item.id)
    setIsEditModalOpen(true)
  }

  const renderDashboard = () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3"><Package className="w-10 h-10 text-blue-600" aria-hidden="true" /></div>
          <p className="text-sm text-gray-500">Total Items</p>
          <p className="text-2xl font-bold text-gray-900">{totalItems}</p>
        </div>
        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3"><Truck className="w-10 h-10 text-green-600" aria-hidden="true" /></div>
          <p className="text-sm text-gray-500">Items Received</p>
          <p className="text-2xl font-bold text-gray-900">{itemsReceived}</p>
        </div>
        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3"><ArrowUpRight className="w-10 h-10 text-orange-600" aria-hidden="true" /></div>
          <p className="text-sm text-gray-500">Items Shipped</p>
          <p className="text-2xl font-bold text-gray-900">{itemsShipped}</p>
        </div>
        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3"><AlertTriangle className="w-10 h-10 text-red-600" aria-hidden="true" /></div>
          <p className="text-sm text-gray-500">Low Stock Alerts</p>
          <p className="text-2xl font-bold text-gray-900">{lowStockItems}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-6"><PieChart className="w-5 h-5 text-green-600" /><h3 className="text-lg font-semibold text-gray-900">Stock Status</h3></div>
          {statusData.length === 0 ? <p className="text-gray-500 text-center py-8">No inventory data</p> : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsPie>
                  <Pie data={statusData} cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={5} dataKey="value">
                    {statusData.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} />)}
                  </Pie>
                  <Tooltip />
                </RechartsPie>
              </ResponsiveContainer>
              <div className="flex justify-center gap-4 mt-2">
                {statusData.map((item, index) => (
                  <div key={index} className="flex items-center gap-1">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: item.color }} />
                    <span className="text-xs text-gray-600">{item.name}: {item.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-6"><Layers className="w-5 h-5 text-blue-600" /><h3 className="text-lg font-semibold text-gray-900">By Category</h3></div>
          {categoryData.length === 0 ? <p className="text-gray-500 text-center py-8">No category data</p> : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsPie>
                  <Pie data={categoryData} cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={5} dataKey="value">
                    {categoryData.map((_, index) => <Cell key={`cell-${index}`} fill={['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899'][index % 5]} />)}
                  </Pie>
                  <Tooltip />
                </RechartsPie>
              </ResponsiveContainer>
              <div className="flex flex-wrap justify-center gap-2 mt-2">
                {categoryData.map((item, index) => (
                  <div key={index} className="flex items-center gap-1">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899'][index % 5] }} />
                    <span className="text-xs text-gray-600">{item.name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-6"><BarChart3 className="w-5 h-5 text-purple-600" /><h3 className="text-lg font-semibold text-gray-900">Shipment Activity</h3></div>
          {shipmentActivityData.length === 0 ? <p className="text-gray-500 text-center py-8">No shipment data</p> : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={shipmentActivityData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="inbound" fill="#10b981" name="Inbound" />
                  <Bar dataKey="outbound" fill="#3b82f6" name="Outbound" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {lowStockItems > 0 && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg" role="alert">
          <div className="flex items-center">
            <AlertTriangle className="w-5 h-5 text-red-600 mr-3" aria-hidden="true" />
            <p className="text-sm font-medium text-red-800">{lowStockItems} item(s) are below reorder level. Production has been notified automatically.</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4"><Clock className="w-5 h-5 text-blue-600" /><h3 className="text-lg font-semibold text-gray-900">Recent Shipments</h3></div>
          <div className="space-y-3">
            {shipments.slice(0, 5).map(shipment => (
              <div key={shipment.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <div className="flex items-center gap-3">
                  {shipment.type === 'inbound' ? <Truck className="w-5 h-5 text-green-600" /> : <ArrowUpRight className="w-5 h-5 text-blue-600" />}
                  <div>
                    <p className="text-sm font-medium text-gray-900">{shipment.type === 'inbound' ? 'Inbound' : 'Outbound'} - {shipment.inventory?.item_name || 'Unknown'}</p>
                    <p className="text-xs text-gray-500">{shipment.type === 'inbound' ? `From: ${shipment.supplier || 'N/A'}` : `To: ${shipment.client || 'N/A'}`}</p>
                  </div>
                </div>
                <span className={`px-2 py-1 text-xs font-medium rounded-full ${shipment.type === 'inbound' ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'}`}>{shipment.quantity} units</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4"><TrendingUp className="w-5 h-5 text-orange-600" /><h3 className="text-lg font-semibold text-gray-900">Pending Transfers ({transferRequests.length})</h3></div>
          <div className="space-y-3">
            {transferRequests.length === 0 ? <p className="text-gray-500 text-center py-4">No pending transfers</p> : (
              transferRequests.slice(0, 5).map(request => (
                <div key={request.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                  <div>
                    <p className="text-sm font-medium text-gray-900">{request.product_name}</p>
                    <p className="text-xs text-gray-500">{request.quantity} {request.unit}</p>
                  </div>
                  {canModifyWarehouse && (
                    <div className="flex gap-1">
                      <button onClick={() => handleAcceptTransfer(request.id, request)} className="px-2 py-1 text-xs font-medium text-green-600 bg-green-50 hover:bg-green-100 rounded">Accept</button>
                      <button onClick={() => handleRejectTransfer(request.id)} className="px-2 py-1 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded">Reject</button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )

  const renderInventory = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-gray-900">Inventory Overview</h2>
        {canModifyWarehouse && (
          <div className="flex gap-2">
            <button onClick={() => setIsShipmentModalOpen(true)} className="flex items-center px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-lg hover:bg-green-700"><Truck className="w-4 h-4 mr-2" /> Shipment</button>
            <button onClick={() => setIsAddModalOpen(true)} className="flex items-center px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700"><Plus className="w-4 h-4 mr-2" /> Add Item</button>
          </div>
        )}
      </div>

      {lowStockItems > 0 && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg" role="alert">
          <div className="flex items-center"><AlertTriangle className="w-5 h-5 text-red-600 mr-3" aria-hidden="true" /><p className="text-sm font-medium text-red-800">{lowStockItems} item(s) are below reorder level.</p></div>
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Item</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">SKU</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Quantity</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Location</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                {canModifyWarehouse && <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {loading ? <tr><td colSpan={canModifyWarehouse ? 6 : 5} className="px-6 py-8 text-center text-gray-500">Loading...</td></tr> :
                inventory.length === 0 ? <tr><td colSpan={canModifyWarehouse ? 6 : 5} className="px-6 py-8 text-center text-gray-500">No inventory items yet</td></tr> :
                  inventory.map((item: InventoryItem) => (
                    <tr key={item.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 text-sm font-medium text-gray-900">{item.item_name}</td>
                      <td className="px-6 py-4 text-sm text-gray-500">{item.sku}</td>
                      <td className="px-6 py-4"><p className="text-sm font-medium text-gray-900">{item.quantity} {item.unit}</p><p className="text-xs text-gray-500">Reorder: {item.reorder_level} {item.unit}</p></td>
                      <td className="px-6 py-4 text-sm text-gray-600">{item.location || 'N/A'}</td>
                      <td className="px-6 py-4">{getStatusBadge(item)}</td>
                      {canModifyWarehouse && (
                        <td className="px-6 py-4"><button onClick={() => handleEdit(item)} aria-label={`Edit inventory item ${item.item_name}`} className="text-blue-600 hover:text-blue-800 text-sm font-medium"><Edit2 className="w-4 h-4" aria-hidden="true" /></button></td>
                      )}
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  const renderTransfers = () => (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-gray-900">Pending Production Transfers</h2>
      <p className="text-sm text-gray-500">Review and accept/reject finished goods from production</p>
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Product</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Quantity</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Requested At</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {loading ? <tr><td colSpan={4} className="px-6 py-8 text-center text-gray-500">Loading...</td></tr> :
                transferRequests.length === 0 ? <tr><td colSpan={4} className="px-6 py-8 text-center text-gray-500">No pending transfer requests</td></tr> :
                  transferRequests.map((request) => (
                    <tr key={request.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 text-sm font-medium text-gray-900">{request.product_name}</td>
                      <td className="px-6 py-4 text-sm text-gray-600">{request.quantity} {request.unit}</td>
                      <td className="px-6 py-4 text-sm text-gray-600">{new Date(request.created_at).toLocaleString()}</td>
                      <td className="px-6 py-4">
                        {canModifyWarehouse && (
                          <div className="flex gap-2">
                            <button onClick={() => handleAcceptTransfer(request.id, request)} className="flex items-center px-3 py-1.5 text-xs font-medium text-white bg-green-600 rounded-lg hover:bg-green-700 transition"><CheckCircle className="w-3 h-3 mr-1" aria-hidden="true" /> Accept</button>
                            <button onClick={() => handleRejectTransfer(request.id)} className="flex items-center px-3 py-1.5 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 transition"><XCircle className="w-3 h-3 mr-1" aria-hidden="true" /> Reject</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  const renderShipments = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-gray-900">Shipment History</h2>
        {canModifyWarehouse && (
          <button onClick={() => setIsShipmentModalOpen(true)} className="flex items-center px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-lg hover:bg-green-700"><Truck className="w-4 h-4 mr-2" /> Record Shipment</button>
        )}
      </div>
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Type</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Item</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Quantity</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">From/To</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {loading ? <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500">Loading...</td></tr> :
                shipments.length === 0 ? <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500">No shipments yet</td></tr> :
                  shipments.map((shipment: Shipment) => (
                    <tr key={shipment.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4"><span className={`px-2.5 py-1 text-xs font-medium rounded-full ${shipment.type === 'inbound' ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'}`}>{shipment.type === 'inbound' ? 'Inbound' : 'Outbound'}</span></td>
                      <td className="px-6 py-4 text-sm font-medium text-gray-900">{shipment.inventory?.item_name || 'Unknown Item'}</td>
                      <td className="px-6 py-4 text-sm text-gray-600">{shipment.quantity} units</td>
                      <td className="px-6 py-4 text-sm text-gray-600">{shipment.type === 'inbound' ? `From: ${shipment.supplier || 'N/A'}` : `To: ${shipment.client || 'N/A'}`}</td>
                      <td className="px-6 py-4 text-sm text-gray-600">{new Date(shipment.created_at).toLocaleDateString()}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  const renderRequests = () => (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-gray-900">Pending Material Requests</h2>
      {pendingRequests.length === 0 ? (
        <div className="p-8 text-center text-gray-500 bg-white rounded-lg border"><p>No pending requests from Production.</p></div>
      ) : (
        <div className="space-y-3">
          {pendingRequests.map((req) => (
            <div key={req.id} className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-bold text-gray-900">{req.material_name}</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${req.urgency === 'high' ? 'bg-red-100 text-red-700' : req.urgency === 'medium' ? 'bg-orange-100 text-orange-700' : 'bg-gray-100 text-gray-700'}`}>{req.urgency.toUpperCase()} PRIORITY</span>
                </div>
                <p className="text-sm text-gray-600">Requested by: <span className="font-medium">{req.requested_by_name}</span> • Quantity: <span className="font-medium">{req.quantity} {req.unit}</span></p>
              </div>
              <div className="flex gap-2 w-full md:w-auto">
                {canModifyWarehouse ? (
                  <>
                    <button onClick={() => handleRequestAction(req.id, 'rejected')} disabled={reqLoading} className="flex-1 md:flex-none px-4 py-2 text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition disabled:opacity-50">Reject</button>
                    <button onClick={() => handleRequestAction(req.id, 'approved')} disabled={reqLoading} className="flex-1 md:flex-none px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-lg hover:bg-green-700 transition disabled:opacity-50">Approve & Dispatch</button>
                  </>
                ) : (
                  <span className="px-3 py-2 text-xs font-medium text-gray-500 bg-gray-100 rounded-lg border border-gray-200">View Only</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">Warehouse</h1>
        <p className="mt-1 text-sm text-gray-500">Inventory management and shipment tracking</p>
      </div>

      {view === 'dashboard' && renderDashboard()}
      {view === 'inventory' && renderInventory()}
      {view === 'transfers' && renderTransfers()}
      {view === 'shipments' && renderShipments()}
      {view === 'requests' && renderRequests()}

      <AddInventoryModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} onItemAdded={fetchData} />
      <EditInventoryModal isOpen={isEditModalOpen} onClose={() => setIsEditModalOpen(false)} onItemUpdated={fetchData} itemId={editingItemId} />
      <AddShipmentModal isOpen={isShipmentModalOpen} onClose={() => setIsShipmentModalOpen(false)} onShipmentAdded={fetchData} />
    </div>
  )
}

export default WarehousePage